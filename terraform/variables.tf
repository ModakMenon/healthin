################################################################################
# Variables — Health UW (simplified — no certs, no GitHub needed)
################################################################################

variable "aws_region" {
  type    = string
  default = "ap-south-1"
}

variable "project_name" {
  type    = string
  default = "health-uw"
}

variable "environment" {
  type    = string
  default = "prod"
}

variable "vpc_cidr" {
  type    = string
  default = "10.0.0.0/16"
}

variable "availability_zones" {
  type    = list(string)
  default = ["ap-south-1a", "ap-south-1b"]
}

variable "public_subnets" {
  type    = list(string)
  default = ["10.0.1.0/24", "10.0.2.0/24"]
}

variable "private_subnets" {
  type    = list(string)
  default = ["10.0.3.0/24", "10.0.4.0/24"]
}

variable "alb_internal" {
  description = "false = internet-facing (Phase 1) | true = internal (Phase 2)"
  type        = bool
  default     = false
}

variable "acm_certificate_arn" {
  description = "Leave empty — not needed for HTTP-only Phase 1"
  type        = string
  default     = ""
}

variable "app_port" {
  type    = number
  default = 10000
}

variable "ecs_cpu" {
  type    = number
  default = 512
}

variable "ecs_memory" {
  type    = number
  default = 1024
}

variable "ecs_desired_count" {
  type    = number
  default = 2
}

variable "frontend_url" {
  description = "Set to ALB DNS name after first terraform apply"
  type        = string
  default     = "*"
}

variable "s3_bucket_name" {
  description = "Must be globally unique across all AWS accounts"
  type        = string
}

variable "admin_username" {
  type    = string
  default = "admin"
}

variable "admin_password" {
  description = "Password to log into the Health UW dashboard"
  type        = string
  sensitive   = true
}
