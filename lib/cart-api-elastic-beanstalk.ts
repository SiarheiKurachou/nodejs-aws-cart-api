import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as elasticbeanstalk from 'aws-cdk-lib/aws-elasticbeanstalk';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3_deployment from 'aws-cdk-lib/aws-s3-deployment';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as path from 'path';

export interface CartApiElasticBeanstalkProps {
  vpc: ec2.IVpc;
  dbSecurityGroup: ec2.ISecurityGroup;
  dbHost: string;
  dbPort: string;
  dbName: string;
  dbSecretArn: string;
  environmentName: string;
  applicationName: string;
}

/**
 * Elastic Beanstalk deployment construct for Cart Service
 *
 * Creates an Elastic Beanstalk environment running the Cart Service Docker image
 * with connection to PostgreSQL database.
 */
export class CartApiElasticBeanstalk extends Construct {
  public readonly environment: elasticbeanstalk.CfnEnvironment;
  public readonly application: elasticbeanstalk.CfnApplication;

  constructor(
    scope: Construct,
    id: string,
    props: CartApiElasticBeanstalkProps,
  ) {
    super(scope, id);

    // Create S3 bucket for Elastic Beanstalk artifacts
    const artifactBucket = new s3.Bucket(this, 'EBArtefactsBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // Create EB application
    this.application = new elasticbeanstalk.CfnApplication(
      this,
      'CartApiApplication',
      {
        applicationName: props.applicationName,
        description: 'Cart Service API - Elastic Beanstalk Application',
      },
    );

    // Create EB application version from Dockerfile
    const appSourceDirectory = path.join(__dirname, '..');

    const appSourceArchive = s3_deployment.Source.asset(appSourceDirectory, {
      exclude: [
        '.git',
        '.gitignore',
        'node_modules',
        'dist',
        'coverage',
        '.env',
        '.env.local',
        'test',
        'cdk.out',
        '.elasticbeanstalk',
        '*.md',
      ],
    });

    const deployment = new s3_deployment.BucketDeployment(
      this,
      'DeployAppSource',
      {
        sources: [appSourceArchive],
        destinationBucket: artifactBucket,
      },
    );

    const bucket = artifactBucket;
    const key = deployment.objectKeys[0];

    const appVersion = new elasticbeanstalk.CfnApplicationVersion(
      this,
      'CartApiVersion',
      {
        applicationName: this.application.applicationName || '',
        sourceBundle: {
          s3Bucket: bucket.bucketName,
          s3Key: key,
        },
      },
    );

    appVersion.addDependency(this.application);

    // Create security group for EB EC2 instances
    const ebSecurityGroup = new ec2.SecurityGroup(this, 'EBSecurityGroup', {
      vpc: props.vpc,
      description: 'Security group for Elastic Beanstalk Cart Service',
      allowAllOutbound: true,
    });

    // Allow inbound HTTP/HTTPS
    ebSecurityGroup.addIngressRule(
      ec2.Peer.anyIpv4(),
      ec2.Port.tcp(80),
      'Allow HTTP',
    );
    ebSecurityGroup.addIngressRule(
      ec2.Peer.anyIpv4(),
      ec2.Port.tcp(443),
      'Allow HTTPS',
    );

    // Allow EB to access PostgreSQL
    props.dbSecurityGroup.addIngressRule(
      ebSecurityGroup,
      ec2.Port.tcp(5432),
      'Allow PostgreSQL from Elastic Beanstalk',
    );

    // Create IAM role for EB EC2 instances
    const ebInstanceRole = new iam.Role(this, 'EBInstanceRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'AWSElasticBeanstalkWorkerTier',
        ),
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'AWSElasticBeanstalkWebTier',
        ),
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'AWSElasticBeanstalkMulticontainerDocker',
        ),
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'CloudWatchAgentServerPolicy',
        ),
      ],
    });

    // Grant access to the database secret
    const secret = cdk.SecretValue.secretsManager(props.dbSecretArn);
    ebInstanceRole.addToPrincipalPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ['secretsmanager:GetSecretValue'],
        resources: [props.dbSecretArn],
      }),
    );

    // Grant S3 access for logs
    artifactBucket.grantReadWrite(ebInstanceRole);

    const instanceProfile = new iam.InstanceProfile(this, 'EBInstanceProfile', {
      role: ebInstanceRole,
    });

    // Create EB environment
    this.environment = new elasticbeanstalk.CfnEnvironment(
      this,
      'CartApiEnvironment',
      {
        environmentName: props.environmentName,
        applicationName: this.application.applicationName || '',
        versionLabel: appVersion.ref,
        platformArn: cdk.Stack.of(this).formatArn({
          service: 'elasticbeanstalk',
          resource: `platform/Docker running on 64bit Amazon Linux 2`,
          arnFormat: cdk.ArnFormat.NO_RESOURCE_NAME,
        }),
        optionSettings: [
          // Environment type - single instance
          {
            namespace: 'aws:elasticbeanstalk:environment',
            optionName: 'EnvironmentType',
            value: 'SingleInstance',
          },
          {
            namespace: 'aws:elasticbeanstalk:environment',
            optionName: 'LoadBalancerType',
            value: 'classic',
          },
          // Auto Scaling Group settings
          {
            namespace: 'aws:autoscaling:asg',
            optionName: 'MinSize',
            value: '1',
          },
          {
            namespace: 'aws:autoscaling:asg',
            optionName: 'MaxSize',
            value: '1',
          },
          // Instance type
          {
            namespace: 'aws:ec2:instances',
            optionName: 'InstanceTypes',
            value: 't3.micro',
          },
          // VPC configuration
          {
            namespace: 'aws:ec2:vpc',
            optionName: 'VPCId',
            value: props.vpc.vpcId,
          },
          {
            namespace: 'aws:ec2:vpc',
            optionName: 'Subnets',
            value: props.vpc.publicSubnets.map((s) => s.subnetId).join(','),
          },
          {
            namespace: 'aws:ec2:vpc',
            optionName: 'SecurityGroups',
            value: ebSecurityGroup.securityGroupId,
          },
          {
            namespace: 'aws:ec2:vpc',
            optionName: 'ELBSubnets',
            value: props.vpc.publicSubnets.map((s) => s.subnetId).join(','),
          },
          // IAM instance profile
          {
            namespace: 'aws:autoscaling:launchconfiguration',
            optionName: 'IamInstanceProfile',
            value: instanceProfile.instanceProfileName || '',
          },
          // CloudWatch logs
          {
            namespace: 'aws:elasticbeanstalk:cloudwatch:logs',
            optionName: 'StreamLogs',
            value: 'true',
          },
          {
            namespace: 'aws:elasticbeanstalk:cloudwatch:logs',
            optionName: 'DeleteOnTerminate',
            value: 'true',
          },
          {
            namespace: 'aws:elasticbeanstalk:cloudwatch:logs',
            optionName: 'RetentionInDays',
            value: '7',
          },
          // Health reporting
          {
            namespace: 'aws:elasticbeanstalk:healthreporting:system',
            optionName: 'SystemType',
            value: 'Enhanced',
          },
          // Environment variables
          {
            namespace: 'aws:elasticbeanstalk:application:environment',
            optionName: 'DB_HOST',
            value: props.dbHost,
          },
          {
            namespace: 'aws:elasticbeanstalk:application:environment',
            optionName: 'DB_PORT',
            value: props.dbPort,
          },
          {
            namespace: 'aws:elasticbeanstalk:application:environment',
            optionName: 'DB_NAME',
            value: props.dbName,
          },
          {
            namespace: 'aws:elasticbeanstalk:application:environment',
            optionName: 'DB_SSL',
            value: 'false',
          },
          {
            namespace: 'aws:elasticbeanstalk:application:environment',
            optionName: 'DB_SECRET_ARN',
            value: props.dbSecretArn,
          },
          {
            namespace: 'aws:elasticbeanstalk:application:environment',
            optionName: 'NODE_ENV',
            value: 'production',
          },
          // Docker settings
          {
            namespace: 'aws:elasticbeanstalk:container:docker',
            optionName: 'GracefulShutdownTimeout',
            value: '20',
          },
          {
            namespace: 'aws:elasticbeanstalk:container:docker',
            optionName: 'HealthyThreshold',
            value: '3',
          },
          {
            namespace: 'aws:elasticbeanstalk:container:docker',
            optionName: 'UnhealthyThreshold',
            value: '5',
          },
          {
            namespace: 'aws:elasticbeanstalk:container:docker',
            optionName: 'HealthCheckURL',
            value: '/',
          },
        ],
      },
    );

    this.environment.addDependency(appVersion);
  }
}
