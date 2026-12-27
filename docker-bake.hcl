variable "IMAGE_NAME" {
  default = "kakuin"
}

variable "VERSION" {
  default = "0.2.0"
}

variable "VCS_REF" {
  default = "unknown"
}

variable "BUILD_DATE" {
  default = "unknown"
}

group "default" {
  targets = ["runtime"]
}

group "all" {
  targets = ["runtime", "verify", "artifacts"]
}

target "runtime" {
  context    = "."
  dockerfile = "Dockerfile"
  target     = "runtime"
  args = {
    VERSION    = VERSION
    VCS_REF    = VCS_REF
    BUILD_DATE = BUILD_DATE
  }
  tags = [
    "${IMAGE_NAME}:${VERSION}",
    "${IMAGE_NAME}:latest",
  ]
}

target "verify" {
  context    = "."
  dockerfile = "Dockerfile"
  target     = "verify"
  output     = ["type=cacheonly"]
}

target "artifacts" {
  context    = "."
  dockerfile = "Dockerfile"
  target     = "artifacts"
  output     = ["type=local,dest=./dist"]
}

target "site-dev" {
  context    = "."
  dockerfile = "Dockerfile"
  target     = "site-dev"
  tags       = ["${IMAGE_NAME}-site:dev"]
}

target "release" {
  inherits  = ["runtime"]
  platforms = ["linux/amd64", "linux/arm64"]
}
