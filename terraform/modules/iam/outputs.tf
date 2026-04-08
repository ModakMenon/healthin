output "task_execution_role_arn" {
  value = aws_iam_role.task_execution.arn
}
output "task_role_arn" {
  value = aws_iam_role.task.arn
}
output "codepipeline_role_arn" {
  value = aws_iam_role.codepipeline.arn
}
output "codebuild_role_arn" {
  value = aws_iam_role.codebuild.arn
}
