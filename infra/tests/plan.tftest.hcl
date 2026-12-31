# Runs without an AWS account:  terraform -chdir=infra init -backend=false && terraform -chdir=infra test
mock_provider "aws" {
  mock_data "aws_availability_zones" { defaults = { names = ["us-east-1a", "us-east-1b"] } }
  mock_data "aws_iam_policy_document" { defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" } }
}

variables {
  image_tag       = "0123456789012345678901234567890123456789"
  certificate_arn = "arn:aws:acm:us-east-1:000000000000:certificate/00000000-0000-0000-0000-000000000000"
}

run "the_database_is_closed_and_kept" {
  command = plan
  assert {
    condition     = !aws_db_instance.main.publicly_accessible && aws_db_instance.main.storage_encrypted
    error_message = "The database must be private and encrypted."
  }
  assert {
    condition     = aws_db_instance.main.deletion_protection && aws_db_instance.main.backup_retention_period >= 7
    error_message = "The database must be protected from deletion and have a week of backups."
  }
  assert {
    condition     = aws_vpc_security_group_ingress_rule.app_to_data.cidr_ipv4 == null
    error_message = "Only the app may reach the database, never an address range."
  }
}

run "visitors_use_https" {
  command = plan
  assert {
    condition     = aws_lb_listener.http.default_action[0].type == "redirect" && aws_lb_listener.https.protocol == "HTTPS"
    error_message = "HTTP must lead to HTTPS."
  }
}

run "a_moving_tag_is_refused" {
  command = plan
  variables { image_tag = "latest" }
  expect_failures = [var.image_tag]
}
