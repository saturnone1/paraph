interface TeamName {
  id: string;
  name: string;
  slug: string;
}

/** The team name, with its slug when another team in the list has the same name. */
export function teamLabel(team: TeamName, teams: readonly TeamName[]): string {
  return teams.some(other => other.id !== team.id && sameTeamName(other.name, team.name)) ? `${team.name} (${team.slug})` : team.name;
}

export function sameTeamName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}
