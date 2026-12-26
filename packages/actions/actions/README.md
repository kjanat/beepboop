# Beepboop GitHub Actions

Use the published path in a workflow, for example
`kjanat/beepboop/actions/begin@v1`. Each guide covers the job permissions,
inputs and outputs for that action.

## Release workflows

| Action                                 | When to use it                                                                         |
| -------------------------------------- | -------------------------------------------------------------------------------------- |
| [start](start/README.md)               | Request a release for a stream and version.                                            |
| [begin](begin/README.md)               | Connect the current workflow run to an execution and get its release context.          |
| [prepare](prepare/README.md)           | Apply a version plan and submit the changes, optionally running generators in between. |
| [publish](publish/README.md)           | Build and publish Cargo, npm and PyPI packages in dependency order.                    |
| [publish-npm](publish-npm/README.md)   | Publish and verify a tested npm tarball without a Beepboop execution.                  |
| [report](report/README.md)             | Record publications and artifacts produced by custom steps.                            |
| [publish-refs](publish-refs/README.md) | Push the version tag or move the configured major and minor aliases.                   |

## GitHub releases

| Action                                                     | When to use it                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------- |
| [draft-release](draft-release/README.md)                   | Get the ID and upload URL of an execution's draft.                        |
| [upload-release-assets](upload-release-assets/README.md)   | Upload and verify files on a draft by its release ID.                     |
| [publish-release](publish-release/README.md)               | Publish the GitHub release for a tracked execution and record the result. |
| [publish-tagged-release](publish-tagged-release/README.md) | Create a GitHub release from the tag that triggered a workflow.           |

## Repository automation

| Action                                 | When to use it                                                          |
| -------------------------------------- | ----------------------------------------------------------------------- |
| [token](token/README.md)               | Request a GitHub App token and Git identity for the bot.                |
| [credentials](credentials/README.md)   | Supply registry authentication or granted secrets to your own commands. |
| [pull-request](pull-request/README.md) | Commit changes from a checkout and open or update a pull request.       |
| [triage](triage/README.md)             | Preview or apply labels to an issue or pull request.                    |

## Package manifests

| Action                                           | What it generates                               |
| ------------------------------------------------ | ----------------------------------------------- |
| [generate-homebrew](generate-homebrew/README.md) | A Homebrew cask.                                |
| [generate-scoop](generate-scoop/README.md)       | A Scoop manifest.                               |
| [generate-winget](generate-winget/README.md)     | WinGet version, installer and locale manifests. |

## Compatibility and setup

- [release](release/README.md) is the deprecated name for `start`.
- [deps/bun](deps/bun/README.md) sets up Bun for the actions that need it.
