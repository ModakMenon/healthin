output "cluster_name" {
  value = aws_ecs_cluster.main.name
}
output "cluster_arn" {
  value = aws_ecs_cluster.main.arn
}
output "service_name" {
  value = aws_ecs_service.app.name
}
output "service_arn" {
  value = aws_ecs_service.app.id
}
output "task_definition" {
  value = aws_ecs_task_definition.app.arn
}
output "log_group_name" {
  value = aws_cloudwatch_log_group.app.name
}
output "ecs_sg_id" {
  value = aws_security_group.ecs.id
}
