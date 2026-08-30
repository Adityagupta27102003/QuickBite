# docker/ca-certs

Drop any locally-trusted root CA `.pem` files here (e.g. an antivirus's HTTPS-scanning
certificate) if your machine's network setup causes Docker builds to fail with TLS/certificate
errors when installing npm packages. Every Dockerfile in this repo copies this directory in and
appends any `.pem` files found to the image's CA trust bundle before running `npm ci`.

Files here are gitignored (except this README and `.gitkeep`) — they're specific to one
machine's local network/antivirus setup, not something to commit or rely on for other machines
or the production server.
