# Security and privacy

This is a single-workspace local prototype. Do not expose it to the public internet. LAN HTTP is not encrypted. No formal security audit has been performed.

Keep all production data, backups, media, API keys, OAuth tokens, passwords and SSH private keys outside the repository. A gitignore is only a safeguard, not a secret scanner. Inspect staged files and diffs before every commit. Use separate sandbox credentials and synthetic data. Keep automatic reports disabled unless explicitly desired.

Before external beta: threat model, authorization and isolation review, HTTPS, credential storage review, dependency review, accessibility testing, backup/restore tests, licensing and privacy review. Report vulnerabilities privately to the repository owner; do not post credentials in issues.
