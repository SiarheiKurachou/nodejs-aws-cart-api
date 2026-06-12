# nodejs-aws-cart-api

## Installation

```bash
npm install
```

## Database

Application data is persisted in PostgreSQL via Knex query builder.

Copy env template and configure DB credentials:

```bash
cat env.example > .env
```

Required PostgreSQL variables:

- DB_HOST
- DB_PORT
- DB_USER
- DB_PASSWORD
- DB_NAME
- DB_SSL

Optional:

- DB_SECRET_ARN (if set, app can fetch DB credentials from AWS Secrets Manager)



## Running the app

```bash
# development
npm run start

# watch mode
npm run start:dev

# production mode
npm run start:prod
```


## Test

```bash
# unit tests
npm run test

# e2e tests
npm run test:e2e

# test coverage
npm run test:cov
```

### Create user and get auth token

register user with `POST` http://localhost:4000/api/auth/register

Body:
```json
{
  "name": "your_github_login",
  "password": "TEST_PASSWORD"
}
```

**get token** with `POST` http://localhost:4000/api/auth/login

Body
```json
{
  "username": "your_github_login",
  "password": "TEST_PASSWORD"
}
```
Response
```json
{
  "token_type": "Basic",
  "access_token": "eW91ckdpdGh1YkxvZ2luOlRFU1RfUEFTU1dPUkQ="
}

```

**Or you can do it with bash script, make sure you have installed `curl` in your system**

Put content of env.example to .env and **update credentials**:
```bash
cat env.example > .env
```

Create user and get token
```bash
./get-token.sh
```
if command failed make script executable
```bash
chmod +x ./get-token.sh
```

## Deploy To AWS Lambda With CDK

This project can be deployed as a Lambda-backed API Gateway using AWS CDK.

Important stack naming note:
- Existing stack in the account: `epam-shop-website-stack`
- Cart API stack created by this project: `epam-shop-cart-api-stack`

The stack names are intentionally different to avoid collisions with existing services.

### 1) Configure AWS credentials

Make sure your AWS credentials and region are configured:

```bash
aws configure
```

### 2) Bootstrap CDK (first time per account/region)

```bash
npm run cdk:bootstrap
```

### 3) Synthesize and deploy

```bash
npm run cdk:synth
npm run cdk:deploy
```

When deploying, pass your EC2 key pair and lock SSH access to your IP:

```bash
npm run cdk:deploy -- \
  --parameters BastionKeyPairName=<your-existing-keypair-name> \
  --parameters BastionSshCidr=<your-public-ip>/32
```

Optional parameters:

```bash
--parameters CartApiDatabaseName=cartapi
```

### PostgreSQL + pgAdmin access

- RDS PostgreSQL is created in private subnets (not public)
- EC2 bastion host is created in public subnet
- PostgreSQL ingress is allowed only from the bastion host

Use pgAdmin with an SSH tunnel:

- SSH Host: output `BastionPublicIp`
- SSH Username: `ec2-user`
- SSH Key file: private key matching `BastionKeyPairName`
- DB Host: output `PostgresEndpointAddress`
- DB Port: output `PostgresEndpointPort` (5432)
- DB Username/Password: from Secrets Manager output `PostgresSecretArn`

RDS instance retention/safety:

- `deletionProtection: true`
- `removalPolicy: RETAIN`

This helps keep the existing DB instance during stack changes/deletions.

### Lambda DB credential flow

During CDK deployment, Lambda receives:

- DB_HOST, DB_PORT, DB_NAME from created RDS instance
- DB_SECRET_ARN from generated RDS admin secret

The Lambda runtime reads credentials from Secrets Manager via DB_SECRET_ARN and
uses them for PostgreSQL connection.

You can override the stack name if needed:

```bash
CART_API_STACK_NAME=my-custom-cart-api-stack npm run cdk:deploy
```

