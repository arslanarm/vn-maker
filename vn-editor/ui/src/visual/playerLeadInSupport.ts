// Which lead-in the player on the stage takes (`still_lead_in_version`, 0: none),
// for code that must not import the stage session (the editor store): the
// stage session keeps it in step with its `stillLeadIn` (#f7na4bzp).

let version = 0;

export function setPlayerLeadInVersion(value: number): void {
  version = value;
}

export function playerLeadInVersion(): number {
  return version;
}
