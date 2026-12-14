# Publish a verified npm tarball to GitHub Releases

Use this action after npm trusted publishing in the same workflow. Run on Ubuntu with `contents: read` and `id-token: write`. Download the artifact into a clean directory, then pass the outputs from the original signed tag check and the current Beepboop execution.

```yaml
- uses: kjanat/beepboop/actions/publish-npm-release@v1
  with:
    package: '@sample/widget'
    directory: ${{ runner.temp }}/npm
    tag: ${{ env.BEEPBOOP_RELEASE_TAG }}
    tag-object: ${{ needs.package.outputs.tag }}
    source: ${{ needs.package.outputs.source }}
    execution-id: ${{ steps.beepboop.outputs.execution-id }}
```

The action expects `widget-X.Y.Z.tgz` for tag `vX.Y.Z`. It verifies Sigstore provenance for the original workflow path, tag, repository, commit and bytes before requesting a write token. It checks npm integrity and the tag object again, resumes any draft and compares the uploaded bytes before publishing. A different existing asset stops the job. Serialize runs per tag.
