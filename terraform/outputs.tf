################################################################################
# Outputs — Health UW
################################################################################

output "alb_dns_name" {
  description = "Your app URL — open this in browser after deployment"
  value       = "http://${module.alb.dns_name}"
}

output "ecr_repository_url" {
  description = "ECR URL — used in docker push commands"
  value       = aws_ecr_repository.app.repository_url
}

output "s3_bucket_name" {
  description = "S3 bucket for documents and workflows"
  value       = module.s3.bucket_name
}

output "ecs_cluster_name" {
  description = "ECS cluster name"
  value       = module.ecs.cluster_name
}

output "ecs_service_name" {
  description = "ECS service name"
  value       = module.ecs.service_name
}

output "deploy_commands" {
  description = "Copy-paste these commands after terraform apply to deploy your app"
  value       = <<-EOT

    ── Step 1: Build and push Docker image ─────────────────────────────────────
    cd ../app/backend

    aws ecr get-login-password --region ap-south-1 | \
      docker login --username AWS --password-stdin ${aws_ecr_repository.app.repository_url}

    docker build -t health-uw .
    docker tag health-uw:latest ${aws_ecr_repository.app.repository_url}:latest
    docker push ${aws_ecr_repository.app.repository_url}:latest

    ── Step 2: Force ECS to deploy the new image ────────────────────────────────
    aws ecs update-service \
      --cluster ${module.ecs.cluster_name} \
      --service ${module.ecs.service_name} \
      --force-new-deployment \
      --region ap-south-1

    ── Step 3: Open your app ────────────────────────────────────────────────────
    http://${module.alb.dns_name}

    Login: admin / (your admin_password from terraform.tfvars)
    ─────────────────────────────────────────────────────────────────────────────
  EOT
}
