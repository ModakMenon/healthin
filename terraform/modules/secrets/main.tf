################################################################################
# Secrets Manager Module
################################################################################

resource "aws_secretsmanager_secret" "app" {
  name                    = "${var.project_name}/${var.environment}"
  description             = "Health UW app credentials"
  recovery_window_in_days = 7
  tags                    = { Name = "${var.project_name}-${var.environment}-secret" }
}

resource "aws_secretsmanager_secret_version" "app" {
  secret_id = aws_secretsmanager_secret.app.id
  secret_string = jsonencode({
    SESSION_SECRET = random_password.session_secret.result
    ADMIN_USERNAME = var.admin_username
    ADMIN_PASSWORD = var.admin_password
  })
}

resource "random_password" "session_secret" {
  length  = 64
  special = true
}
