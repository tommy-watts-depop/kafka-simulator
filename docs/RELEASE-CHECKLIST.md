# Release checklist

The supplied v0.1.0 tag is an engineering-preview baseline, not a completed teaching
release. The native browser and real-Kafka gates are still open.

- [ ] Select a repository owner, visibility, licence, and security reporting channel.
- [ ] Run `npm ci` on a patched supported Node version from a clean checkout.
- [ ] Pass `npm run check` and retain coverage evidence.
- [ ] Pass normal HTTP `npm run test:e2e`, including storage/reload.
- [ ] Pass `npm run test:kafka`; inspect observed feature profile and cleanup.
- [ ] Obtain Kafka behaviour review for the supported profile and visible limitations.
- [ ] Check target-device responsiveness, reduced motion, keyboard and screen-reader use.
- [ ] Review exercise objectives with target learners; remove misleading shortcuts.
- [ ] Audit dependencies/container images, pin release image digests and review CI action
      pinning. The preview currently uses version tags, not verified immutable digests.
- [ ] Review CSP, cache policy, source-map publication and static-host MIME types.
- [ ] Confirm imports fail safely and incompatible saved runs receive a useful message.
- [ ] Record engine/profile/schema changes in CHANGELOG and make compatibility explicit.
- [ ] Build from a clean tree; tag the reviewed commit and run `npm run release:archive`.
- [ ] Smoke-test the actual hosted build, not only the development server.
- [ ] Retain the previous static build for rollback. Do not reuse a version identifier
      for changed simulation semantics.

GitHub workflow files do not themselves enable branch protection, access control,
security reporting, deployments, or required status checks. Configure those after
creating the remote repository. There is no remote repository or hosted deployment
created by the local bootstrap.
