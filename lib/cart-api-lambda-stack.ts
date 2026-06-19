import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as rds from 'aws-cdk-lib/aws-rds';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { CartApiElasticBeanstalk } from './cart-api-elastic-beanstalk';

export class CartApiLambdaStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const keyPairName = new cdk.CfnParameter(this, 'BastionKeyPairName', {
      type: 'AWS::EC2::KeyPair::KeyName',
      description:
        'Existing EC2 key pair name used to connect to the bastion host.',
    });

    const sshCidr = new cdk.CfnParameter(this, 'BastionSshCidr', {
      type: 'String',
      default: '0.0.0.0/0',
      description:
        'CIDR block allowed to connect to bastion host on port 22. Restrict to your IP whenever possible.',
    });

    const databaseName = new cdk.CfnParameter(this, 'CartApiDatabaseName', {
      type: 'String',
      default: 'cartapi',
      allowedPattern: '^[a-zA-Z][a-zA-Z0-9_]*$',
      description: 'Initial PostgreSQL database name.',
    });

    const deployElasticBeanstalk = new cdk.CfnParameter(
      this,
      'DeployElasticBeanstalk',
      {
        type: 'String',
        default: 'false',
        allowedValues: ['true', 'false'],
        description:
          'Whether to deploy Cart Service to Elastic Beanstalk alongside Lambda deployment.',
      },
    );

    const elasticBeanstalkAppName = new cdk.CfnParameter(
      this,
      'ElasticBeanstalkAppName',
      {
        type: 'String',
        default: 'cart-api-eb',
        description: 'Elastic Beanstalk application name',
      },
    );

    const elasticBeanstalkEnvName = new cdk.CfnParameter(
      this,
      'ElasticBeanstalkEnvName',
      {
        type: 'String',
        default: 'prod',
        description: 'Elastic Beanstalk environment name',
      },
    );

    const vpc = new ec2.Vpc(this, 'CartApiVpc', {
      maxAzs: 2,
      natGateways: 0,
      subnetConfiguration: [
        {
          name: 'public',
          subnetType: ec2.SubnetType.PUBLIC,
          cidrMask: 24,
        },
        {
          name: 'private-db',
          subnetType: ec2.SubnetType.PRIVATE_ISOLATED,
          cidrMask: 24,
        },
      ],
    });

    const bastionSg = new ec2.SecurityGroup(this, 'BastionSecurityGroup', {
      vpc,
      description: 'Security group for public bastion host used for DB access',
      allowAllOutbound: true,
    });

    bastionSg.addIngressRule(
      ec2.Peer.ipv4(sshCidr.valueAsString),
      ec2.Port.tcp(22),
      'Allow SSH access to bastion host',
    );

    const dbSg = new ec2.SecurityGroup(this, 'DatabaseSecurityGroup', {
      vpc,
      description: 'Security group for PostgreSQL instance',
      allowAllOutbound: true,
    });

    const lambdaSg = new ec2.SecurityGroup(this, 'LambdaSecurityGroup', {
      vpc,
      description: 'Security group for Cart API Lambda function',
      allowAllOutbound: true,
    });

    dbSg.addIngressRule(
      bastionSg,
      ec2.Port.tcp(5432),
      'Allow PostgreSQL from bastion host only',
    );

    dbSg.addIngressRule(
      lambdaSg,
      ec2.Port.tcp(5432),
      'Allow PostgreSQL from Cart API Lambda',
    );

    const bastionRole = new iam.Role(this, 'BastionInstanceRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'AmazonSSMManagedInstanceCore',
        ),
      ],
    });

    const bastionKeyPair = ec2.KeyPair.fromKeyPairName(
      this,
      'BastionKeyPair',
      keyPairName.valueAsString,
    );

    const bastionInstance = new ec2.Instance(this, 'DatabaseBastionHost', {
      vpc,
      vpcSubnets: {
        subnetType: ec2.SubnetType.PUBLIC,
      },
      securityGroup: bastionSg,
      role: bastionRole,
      keyPair: bastionKeyPair,
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T3,
        ec2.InstanceSize.MICRO,
      ),
      machineImage: ec2.MachineImage.latestAmazonLinux2023(),
    });

    const postgresInstance = new rds.DatabaseInstance(this, 'CartApiPostgres', {
      vpc,
      vpcSubnets: {
        subnetType: ec2.SubnetType.PRIVATE_ISOLATED,
      },
      securityGroups: [dbSg],
      engine: rds.DatabaseInstanceEngine.postgres({
        version: rds.PostgresEngineVersion.VER_16,
      }),
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T4G,
        ec2.InstanceSize.MICRO,
      ),
      credentials: rds.Credentials.fromGeneratedSecret('postgres'),
      databaseName: databaseName.valueAsString,
      instanceIdentifier:
        process.env.CART_DB_INSTANCE_IDENTIFIER ?? 'epam-shop-cart-postgres',
      allocatedStorage: 20,
      maxAllocatedStorage: 100,
      backupRetention: cdk.Duration.days(7),
      storageEncrypted: true,
      multiAz: false,
      publiclyAccessible: false,
      deletionProtection: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      autoMinorVersionUpgrade: true,
    });

    const postgresSecret = postgresInstance.secret;

    if (!postgresSecret) {
      throw new Error('PostgreSQL secret was not created for CartApiPostgres');
    }

    const cartApiLambda = new NodejsFunction(this, 'CartApiLambda', {
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: 'src/lambda.ts',
      handler: 'handler',
      vpc,
      vpcSubnets: {
        subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
      },
      securityGroups: [lambdaSg],
      memorySize: 512,
      timeout: cdk.Duration.seconds(30),
      bundling: {
        sourceMap: true,
        nodeModules: ['knex', 'pg'],
        externalModules: [
          '@nestjs/microservices',
          '@nestjs/microservices/*',
          '@nestjs/websockets',
          '@nestjs/websockets/*',
          'class-transformer',
          'class-validator',
        ],
      },
      environment: {
        NODE_OPTIONS: '--enable-source-maps',
        DB_HOST: postgresInstance.dbInstanceEndpointAddress,
        DB_PORT: postgresInstance.dbInstanceEndpointPort,
        DB_NAME: databaseName.valueAsString,
        DB_SSL: 'false',
        DB_SECRET_ARN: postgresSecret.secretArn,
      },
    });

    postgresSecret.grantRead(cartApiLambda);

    const api = new apigateway.LambdaRestApi(this, 'CartApiGateway', {
      handler: cartApiLambda,
      proxy: true,
      deployOptions: {
        stageName: 'prod',
      },
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
      },
    });

    // Conditionally deploy to Elastic Beanstalk
    if (deployElasticBeanstalk.valueAsString === 'true') {
      const elasticBeanstalk = new CartApiElasticBeanstalk(this, 'CartApiEB', {
        vpc,
        dbSecurityGroup: dbSg,
        dbHost: postgresInstance.dbInstanceEndpointAddress,
        dbPort: postgresInstance.dbInstanceEndpointPort,
        dbName: databaseName.valueAsString,
        dbSecretArn: postgresSecret.secretArn,
        applicationName: elasticBeanstalkAppName.valueAsString,
        environmentName: elasticBeanstalkEnvName.valueAsString,
      });

      new cdk.CfnOutput(this, 'ElasticBeanstalkAppName', {
        value: elasticBeanstalk.application.applicationName || 'N/A',
        description: 'Elastic Beanstalk application name',
      });

      new cdk.CfnOutput(this, 'ElasticBeanstalkEnvName', {
        value: elasticBeanstalk.environment.environmentName || 'N/A',
        description: 'Elastic Beanstalk environment name',
      });

      new cdk.CfnOutput(this, 'ElasticBeanstalkUrl', {
        value: elasticBeanstalk.environment.attrEndpointUrl,
        description: 'Elastic Beanstalk environment URL for Cart Service',
      });
    }

    cdk.Tags.of(this).add('RelatedStack', 'epam-shop-website-stack');

    new cdk.CfnOutput(this, 'CartApiUrl', {
      value: api.url,
      description: 'Public URL for the cart API Lambda gateway',
    });

    new cdk.CfnOutput(this, 'BastionPublicIp', {
      value: bastionInstance.instancePublicIp,
      description: 'Public IP for EC2 bastion host used by pgAdmin SSH tunnel',
    });

    new cdk.CfnOutput(this, 'PostgresEndpointAddress', {
      value: postgresInstance.dbInstanceEndpointAddress,
      description: 'Private endpoint address of PostgreSQL instance',
    });

    new cdk.CfnOutput(this, 'PostgresEndpointPort', {
      value: postgresInstance.dbInstanceEndpointPort,
      description: 'Port of PostgreSQL instance',
    });

    new cdk.CfnOutput(this, 'PostgresSecretArn', {
      value: postgresSecret.secretArn,
      description: 'Secrets Manager ARN for PostgreSQL admin credentials',
    });
  }
}
