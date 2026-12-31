variable "region" {
  type    = string
  default = "us-east-1"
}
variable "image_tag" {
  type        = string
  description = "The commit to run. Tags can't be moved, so this always means the same image."
  validation {
    condition     = can(regex("^[0-9a-f]{40}$", var.image_tag))
    error_message = "Use the full commit id, not a name like latest."
  }
}
variable "certificate_arn" {
  type        = string
  description = "Certificate for the app's address, from AWS Certificate Manager."
}
variable "copies" {
  type    = number
  default = 2
}
variable "database_size" {
  type    = string
  default = "db.t4g.micro"
}
variable "two_zones" {
  type        = bool
  default     = false
  description = "Keep a second database ready in another zone. Doubles its price."
}
