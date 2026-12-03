import { getOptionsFromCliArgs } from './cli-args.js';

// `--help` and `--version` are printed by yargs via `console.log`
function getCliOutput(processArgs: string[]) {
  const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  getOptionsFromCliArgs(processArgs, { exitProcess: false });
  return consoleSpy.mock.calls.map((args) => args.join(' ')).join('\n');
}

describe('cli output', () => {
  it.each(['--version', '-v'])('%s prints the package version', (arg) => {
    // the version is mocked in `automatic-mocks.ts`
    expect(getCliOutput([arg])).toBe('1.2.3-mocked');
  });

  it('--help lists all options', () => {
    const output = getCliOutput(['--help']);

    // the first line is the name of the script, which is the test runner here
    const help = output.slice(output.indexOf('\n')).trim();

    expect(help).toMatchInlineSnapshot(`
      "Options:
            --githubToken, --token, --accessToken,          GitHub token
            --accesstoken                                                                         [string]
        -a, --all                                           List all commits                     [boolean]
            --assignee, --assign                            Add assignees to the target pull request
                                                                                                   [array]
            --autoAssign                                    Auto assign the target pull request to
                                                            yourself                             [boolean]
            --autoMerge                                     Enable auto-merge for created pull requests
                                                                                                 [boolean]
            --autoMergeMethod                               Sets auto-merge method when using
                                                            --auto-merge. Default: merge
                                                           [string] [choices: "merge", "rebase", "squash"]
            --author                                        Show commits by a specific user       [string]
            --cherryPickRef                                 Append commit message with "(cherry picked
                                                            from commit...)                      [boolean]
            --cloneFilter                                   Partial clone filter passed to \`git clone
                                                            --filter\` (e.g. "blob:none")          [string]
            --conflictResolution                            Conflict resolution strategy. Defaults to
                                                            "abort"
                                                           [string] [choices: "abort", "commit", "theirs"]
            --projectConfigFile, --config                   Path to project config                [string]
            --globalConfigFile                              Path to global config                 [string]
            --since                                         ISO-8601 date for filtering commits   [string]
            --until                                         ISO-8601 date for filtering commits   [string]
            --workdir, --dir                                Path to temporary backport repo       [string]
            --verbose, --details                            Show details about each commit       [boolean]
            --draft                                         Publish pull request as draft        [boolean]
            --dryRun                                        Run backport locally without pushing to Github
                                                                                                 [boolean]
            --editor                                        Editor to be opened during conflict resolution
                                                                                                  [string]
            --skipRemoteConfig                              Use local .backportrc.json config instead of
                                                            loading from Github                  [boolean]
            --fork                                          Create backports in fork or origin repo.
                                                            Defaults to true                     [boolean]
            --gitAuthorName                                 Set commit author name                [string]
            --gitAuthorEmail                                Set commit author email               [string]
            --nonInteractive, --json                        Disable interactive prompts and return
                                                            response as JSON                     [boolean]
            --ls                                            List commits instead of backporting them
                                                                                                 [boolean]
            --mainline                                      Parent id of merge commit. Defaults to 1 when
                                                            supplied without arguments            [number]
        -s, --signoff                                       Pass the --signoff option to the cherry-pick
                                                            command                              [boolean]
        -n, --maxCount, --number                            Number of commits to choose from      [number]
            --multiple                                      Select multiple branches/commits     [boolean]
            --multipleBranches                              Backport to multiple branches        [boolean]
            --multipleCommits                               Backport multiple commits            [boolean]
            --noCherryPickRef                               Do not append commit message with "(cherry
                                                            picked from commit...)"              [boolean]
            --noStatusComment                               Don't publish status comment to Github
                                                                                                 [boolean]
            --noVerify                                      Bypass the pre-commit and commit-msg hooks
                                                                                                 [boolean]
            --noFork                                        Create backports in the origin repo  [boolean]
            --onlyMissing                                   Only list commits with missing or unmerged
                                                            backports                            [boolean]
        -p, --path                                          Only list commits touching files under the
                                                            specified path                         [array]
            --prDescription, --description                  Description to be added to pull request
                                                                                                  [string]
            --prTitle, --title                              Title of pull request                 [string]
        -q, --prQuery                                       Filter source pull requests by a query[string]
            --pullNumber, --pr                              Pull request to backport              [number]
            --resetAuthor                                   Set yourself as commit author        [boolean]
            --reviewer                                      Add reviewer to the target PR          [array]
            --repoForkOwner                                 The owner of the fork where the backport
                                                            branch is pushed. Defaults to the currently
                                                            authenticated user                    [string]
            --repo, --upstream                              Repo owner and name                   [string]
            --sha, --commit                                 Commit sha to backport                [string]
            --noUnmergedBackportsHelp                       Do not list the unmerged backports in PR
                                                            comment                              [boolean]
            --sourceBranch                                  Specify a non-default branch (normally
                                                            "master") to backport from            [string]
            --sourcePRLabel, --sourcePrLabel                Add labels to the source (original) PR [array]
            --copySourcePRLabels, --copySourcePrLabels      Copy labels from source PR to the target PR
                                                                                                 [boolean]
            --copySourcePRReviewers,                        Copy reviewers from the source PR to the
            --copySourcePrReviewers,                        target PR
            --addOriginalReviewers                                                               [boolean]
        -b, --targetBranch, --branch                        Branch(es) to backport to              [array]
            --targetBranchChoice                            List branches to backport to           [array]
        -l, --targetPRLabel, --label                        Add labels to the target (backport) PR [array]
            --backportBranchName                            Name template to use for the branch name of
                                                            the backport                          [string]
            --verify                                        Run the pre-commit and commit-msg hooks
                                                            (opposite of no-verify)              [boolean]
        -v, --version                                       Show version number                  [boolean]
            --help                                          Show help                            [boolean]

      For bugs, feature requests or questions: https://github.com/sorenlouv/backport/issues
      Or contact me directly: https://twitter.com/sorenlouv"
    `);
  });
});
