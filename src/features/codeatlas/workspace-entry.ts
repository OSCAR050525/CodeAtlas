import {
  parseGitHubRepoUrl,
  type ParsedGitHubRepo,
} from "~/features/diagram/github-url";

export type WorkspaceSearchParams = {
  repository?: string | string[];
};

export function parseWorkspaceRepository(
  input: string,
): ParsedGitHubRepo | null {
  const repository = parseGitHubRepoUrl(input);
  return repository && repository.repo !== "." && repository.repo !== ".."
    ? repository
    : null;
}

export function workspaceHref(repository: ParsedGitHubRepo): string {
  const query = new URLSearchParams({
    repository: `${repository.username}/${repository.repo}`,
  });
  return `/workspace?${query.toString()}`;
}

export function repositoryFromSearch(
  params: WorkspaceSearchParams,
): ParsedGitHubRepo | undefined {
  return typeof params.repository === "string"
    ? (parseWorkspaceRepository(params.repository) ?? undefined)
    : undefined;
}
