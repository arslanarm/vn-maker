// Whether the player on the stage takes a lead-in (`still_lead_in_version`),
// for code that must not import the stage session (the editor store): the
// stage session keeps it in step with its `stillLeadIn` (#f7na4bzp).

let takesLeadIn = false;

export function setPlayerTakesLeadIn(value: boolean): void {
  takesLeadIn = value;
}

export function playerTakesLeadIn(): boolean {
  return takesLeadIn;
}
