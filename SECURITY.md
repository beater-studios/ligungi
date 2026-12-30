# Security

Thank you for helping keep ligungi safe.

## Reporting a vulnerability

**Do not open a public issue for security problems.** Use GitHub's private reporting instead:

https://github.com/beater-studios/ligungi/security/advisories/new

Please include, when possible:

- what the issue allows an attacker to do, and its impact;
- steps to reproduce, ideally on a local install (see below);
- the version or commit you tested;
- a suggested fix, if you have one.

We aim to acknowledge reports within 7 days. ligungi is a small project run by volunteers, so a fix may take longer depending on severity. You will get updates on the report itself and, if you want, credit in the advisory published after the fix.

## Supported versions

ligungi is a website first: https://ligungi.org always runs the latest release, and only the latest release and the `main` branch receive fixes, security fixes included. A release stops receiving any fix, security fixes included, as soon as the next release is published; there are no long-term support versions. Anyone running their own copy should update to the latest release.

## Verifying a release

Since 0.13.1, each release on [GitHub Releases](https://github.com/beater-studios/ligungi/releases) is published by the `release` job of [ci.yml](.github/workflows/ci.yml), run by `github-actions[bot]` on `main`, from the first commit with that version whose `check` and `audit` passed: the one that bumped it, unless its checks failed and a later commit fixed them. Releases are immutable: their tag and files cannot change once published. Each one carries a signed attestation from GitHub and, from the release after 0.15.0 on, the CycloneDX SBOM of its commit (`ligungi-X.Y.Z-sbom.cdx.json`).

To check that a release is authentic and its tag was not moved, with the [GitHub CLI](https://cli.github.com/):

```sh
gh release verify v0.15.0 --repo beater-studios/ligungi
```

The expected output names the commit the tag points to (`Resolved tag v0.15.0 to sha1:229644d…`) and ends with `✓ Release v0.15.0 verified!`. The attestation is signed by GitHub's release service (certificate identity `https://dotcom.releases.github.com`), and its subject is `pkg:github/beater-studios/ligungi@v0.15.0` with the commit the tag points to.

To check a file attached to a release, such as the SBOM, against that attestation:

```sh
gh release verify-asset vX.Y.Z ligungi-X.Y.Z-sbom.cdx.json --repo beater-studios/ligungi
```

The command succeeds and reports the file as verified; an error such as `attestation for vX.Y.Z does not contain subject sha256:…` means the file is not the one that was released. The source archives (`.zip` and `.tar.gz`) are built by GitHub on request and are not attested: to check the source, clone the repository and verify the tagged commit as below.

To check who authored the code, look at the commit the tag points to: every commit on `main` since 0.12.2 is signed, either by GitHub (`web-flow`, for squash-merged pull requests) or by the maintainer, [@davydmaker](https://github.com/davydmaker), whose SSH signing key has the fingerprint `SHA256:5B/Hgkn9BztPCv9N0M9A3l+LznIvgst5zVP3z/6v9+c`. `git verify-commit` or the "Verified" badge on GitHub shows which one.

### The server image

The Docker image that runs ligungi.org is built by the `publish` job of [docker.yml](.github/workflows/docker.yml) on every push to `main`, scanned with Trivy, and published to GitHub's container registry as `ghcr.io/beater-studios/ligungi:<commit>` (the full commit SHA) with a build provenance attestation (SLSA): a record, signed through GitHub, of the workflow, the repository and the commit it was built from. The site is deployed only from that image, after its attestation is checked. Every Monday the image the site is running is scanned again: when a critical or high vulnerability with a fix shows up in it, the image is built again, which takes the fixes, and deployed. To check an image yourself:

```sh
gh attestation verify oci://ghcr.io/beater-studios/ligungi:<commit> --repo beater-studios/ligungi \
  --signer-workflow beater-studios/ligungi/.github/workflows/docker.yml --source-ref refs/heads/main
```

The command succeeds only for an image built by that workflow from `main`. The footer of the site shows the short commit it runs; `git rev-parse <short commit>` gives the full one.

## Vulnerabilities in dependencies and code

Dependencies are checked on every pull request and push by `npm audit`, `npm audit signatures`, lockfile-lint and [vet](https://github.com/safedep/vet) ([policy](.github/vet/policy.yml)), and Dependabot opens updates. The code is checked by CodeQL, and the workflows by zizmor. All of these are required checks on `main`, and CodeQL alerts of medium severity or higher block a merge.

How fast findings are fixed:

| Finding | Deadline |
|---|---|
| A known malicious package | Removed at once; a pull request that adds one cannot be merged. |
| A dependency license that cannot be combined with AGPL-3.0-or-later | Never merged; one that changes license later is replaced before the next release. |
| A critical or high vulnerability in a dependency that reaches production | Fixed within 7 days; until then the `audit` check fails on every pull request. |
| A critical or high CodeQL alert | Fixed within 7 days. |
| A moderate vulnerability or a medium CodeQL alert | Fixed within 30 days. |
| A low vulnerability, a low CodeQL alert or a vulnerability only in development tools | With the next routine update, within 90 days. |

No release is published while a critical or high vulnerability in a production dependency is open, since the `release` job runs only after `check` and `audit` pass on the release commit, nor while a critical or high CodeQL alert is open, which the maintainer checks before each version bump. A finding that does not affect ligungi (the vulnerable code is never reached, or only runs at build time) may stay open instead of being fixed, if it is declared as not exploitable: an [OpenVEX](https://openvex.dev/) statement in `.github/vex.json` with the reason, and the same reason when the alert is dismissed. A false positive of a scanner is dismissed with a written reason.

## Incidents involving personal data

If a vulnerability was exploited, or personal data may have been exposed in any other way (a leak, unauthorized access, data lost or changed), the maintainer:

1. Contains it: closes the hole, revokes the credentials and sessions involved and keeps the logs.
2. Assesses it: which data, of how many people, and whether it may cause relevant risk or harm to them (sensitive data, authentication data, data that allows fraud or discrimination, or many people affected).
3. If it may, notifies the ANPD (Brazil's data protection authority) through its incident form and the people affected, within three business days of learning that personal data was involved, as Resolution CD/ANPD 15/2024 requires: what happened, which data, the risks, what was done and what they can do. If something is not known yet, the notice says so and is completed later.
4. Records every incident, notified or not, with its facts, effects and the measures taken, and keeps the record for at least five years.

The privacy policy (`/privacy`) tells players the same.

## Published vulnerabilities

Vulnerabilities fixed in ligungi are published as [GitHub security advisories](https://github.com/beater-studios/ligungi/security/advisories), with the affected and fixed versions, and listed under Security in [CHANGELOG.md](CHANGELOG.md). Vulnerabilities in dependencies that do not affect ligungi are listed in `.github/vex.json` once there is one to list.

## How to test

The project runs locally with `npm install` and `npm run dev` (see the [README](README.md)). Test on your own install, not on the production site.

We ask that you:

- do not access, change or delete other users' data;
- do not run high-volume automated scanners or denial-of-service attacks against ligungi.org;
- give us reasonable time to fix the issue before disclosing it.

Good-faith research within these rules is welcome and will not be treated as an attack.

## Out of scope

- Volumetric denial of service.
- Issues that require prior access to the victim's device or account.
- Missing headers or settings without a demonstrated impact.
- Social engineering and attacks on third-party infrastructure (hosting, CDN and DNS providers, GitHub).
