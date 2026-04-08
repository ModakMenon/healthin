################################################################################
# Health UW Automation Platform — Root Terraform
# AWS ap-south-1 | Amazon Nova Pro (Bedrock) | ECS Fargate
#
# Phase 1: internet-facing (deploy now)
# Phase 2: set var.alb_internal = true + add VPN module
################################################################################

terraform {
  required_version = ">= 1.6.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.40"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  # Uncomment after creating the S3 bucket + DynamoDB table for state
  # backend "s3" {
  #   bucket         = "health-uw-tfstate"
  #   key            = "prod/terraform.tfstate"
  #   region         = "ap-south-1"
  #   dynamodb_table = "health-uw-tfstate-lock"
  #   encrypt        = true
  # }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = var.project_name
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

################################################################################
# Data sources
################################################################################
data "aws_caller_identity" "current" {}

################################################################################
# VPC
################################################################################
module "vpc" {
  source = "./modules/vpc"

  project_name       = var.project_name
  environment        = var.environment
  vpc_cidr           = var.vpc_cidr
  availability_zones = var.availability_zones
  public_subnets     = var.public_subnets
  private_subnets    = var.private_subnets
  aws_region         = var.aws_region
}

################################################################################
# S3
################################################################################
module "s3" {
  source = "./modules/s3"

  project_name = var.project_name
  environment  = var.environment
  bucket_name  = var.s3_bucket_name
}

################################################################################
# IAM roles
################################################################################
module "iam" {
  source = "./modules/iam"

  project_name   = var.project_name
  environment    = var.environment
  s3_bucket_arn  = module.s3.bucket_arn
  aws_region     = var.aws_region
  aws_account_id = data.aws_caller_identity.current.account_id
}

################################################################################
# Secrets Manager
################################################################################
module "secrets" {
  source = "./modules/secrets"

  project_name   = var.project_name
  environment    = var.environment
  admin_username = var.admin_username
  admin_password = var.admin_password
}

################################################################################
# ECR
################################################################################
resource "aws_ecr_repository" "app" {
  name                 = "${var.project_name}-${var.environment}"
  image_tag_mutability = "MUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  encryption_configuration {
    encryption_type = "AES256"
  }
}

resource "aws_ecr_lifecycle_policy" "app" {
  repository = aws_ecr_repository.app.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep last 10 images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 10
      }
      action = { type = "expire" }
    }]
  })
}

################################################################################
# ALB
################################################################################
module "alb" {
  source = "./modules/alb"

  project_name      = var.project_name
  environment       = var.environment
  vpc_id            = module.vpc.vpc_id
  public_subnet_ids = module.vpc.public_subnet_ids
  # Phase 2: change to true to make ALB internal (private)
  internal          = var.alb_internal
  certificate_arn   = var.acm_certificate_arn
  app_port          = var.app_port
}

################################################################################
# ECS Fargate
################################################################################
module "ecs" {
  source = "./modules/ecs"

  project_name            = var.project_name
  environment             = var.environment
  vpc_id                  = module.vpc.vpc_id
  private_subnet_ids      = module.vpc.private_subnet_ids
  alb_target_group_arn    = module.alb.target_group_arn
  alb_security_group_id   = module.alb.security_group_id
  ecr_image_uri           = "${aws_ecr_repository.app.repository_url}:latest"
  task_execution_role_arn = module.iam.task_execution_role_arn
  task_role_arn           = module.iam.task_role_arn
  app_port                = var.app_port
  cpu                     = var.ecs_cpu
  memory                  = var.ecs_memory
  desired_count           = var.ecs_desired_count
  secret_arn              = module.secrets.secret_arn
  s3_bucket               = module.s3.bucket_name
  aws_region              = var.aws_region
  frontend_url            = var.frontend_url
}

# CloudFront and CodePipeline removed — not needed.
# Deploy: docker build in CloudShell → push to ECR → ECS picks it up automatically.
