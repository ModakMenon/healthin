variable "project_name" {
  type = string
}
variable "environment" {
  type = string
}
variable "vpc_id" {
  type = string
}
variable "private_subnet_ids" {
  type = list(string)
}
variable "alb_target_group_arn" {
  type = string
}
variable "alb_security_group_id" {
  type = string
}
variable "ecr_image_uri" {
  type = string
}
variable "task_execution_role_arn" {
  type = string
}
variable "task_role_arn" {
  type = string
}
variable "app_port" {
  type    = number
  default = 10000
}
variable "cpu" {
  type    = number
  default = 512
}
variable "memory" {
  type    = number
  default = 1024
}
variable "desired_count" {
  type    = number
  default = 2
}
variable "secret_arn" {
  type = string
}
variable "s3_bucket" {
  type = string
}
variable "aws_region" {
  type = string
}
variable "frontend_url" {
  type = string
}
