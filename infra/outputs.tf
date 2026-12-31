output "address" { value = aws_lb.main.dns_name }
output "repository" { value = aws_ecr_repository.app.repository_url }
