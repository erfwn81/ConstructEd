# ConstructEd

Our entry for the [ConstructED 2026 hackathon](https://constructed-2026.devpost.com/).

## Work on this from any device

First time on a device (Git required; on a Mac, `xcode-select --install` provides it):

```bash
git clone https://github.com/erfwn81/ConstructEd.git
cd ConstructEd
```

Pushing needs a GitHub sign-in on that device. The simplest way is the
[GitHub CLI](https://cli.github.com/): run `gh auth login` once and accept its offer to
set up Git credentials.

Each time you sit down, and before you switch devices:

```bash
git pull                  # start with the latest work
git add -A
git commit -m "Describe the change"
git push                  # work that is not pushed stays on that device
```

To work in the cloud, open [Claude Code on the web](https://claude.ai/code) and pick this
repository. Cloud work arrives as branches and pull requests; merge them, then `git pull`.

## Secrets

This repository is public. Keep API keys in a local `.env` file, which Git ignores, and
copy that file between devices yourself. List the variable names, without values, in
`.env.example`.
