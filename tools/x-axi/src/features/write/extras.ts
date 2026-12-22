import { dicts, fail, flagList, flagString, str, usage, type Act, type FlagSpec, type Output, type Parsed } from "axi-site-kit";
import { pick, press, type as fill } from "../../composer.ts";
import { communityId, communityUrl, findCommunity, noCommunity } from "../../community.ts";
import { decode } from "../../format.ts";
import { repliersNamed, WHO, WHO_NOTE } from "../../repliers.ts";
import { api } from "./api.ts";

/** What a new post can have besides text and files: a poll, a limit on who can reply, a community. Each gives what to print and what to do in the composer. */
const BIN = "x-axi";
export interface Extras {
  fields: Output;
  /** Before the text: the audience. */
  first: string[];
  /** After the text. */
  then: string[];
  /** Both as recipe steps, and what they leave to do by hand. */
  acts: { first?: Act[]; then?: Act[]; leaves?: string };
}

export const EXTRAS: FlagSpec[] = [
  { name: "poll", type: "repeat", value: "<choice>", desc: "One choice of a poll, 1 to 25 characters; repeat the flag, 2 to 4 times. The text is the question" },
  { name: "poll-for", type: "string", value: "<time>", desc: "How long the poll runs: 30m, 12h, 3d or 1d12h, from 5m to 7d (default 1d)" },
  { name: "who-can-reply", type: "string", value: "<who>", desc: WHO.join(" | ") },
  { name: "community", type: "string", value: "<community>", desc: "Post into this community: its id, its link, or the name of one you are a member of" },
];
export const EXTRAS_NOTE = `--who-can-reply takes ${WHO_NOTE}`;

const [LEAST, MOST, USUAL] = [5, 10_080, 1440];
/** The time as X's button writes it: in days from two days on, and then without the minutes when there are hours. */
function onButton(length: number): string {
  const [days, hours, minutes] = [Math.floor(length / USUAL), Math.floor((length % USUAL) / 60), length % 60];
  const parts = days >= 2 ? [[days, "d"], hours ? [hours, "h"] : [minutes, "m"]] : [[days * 24 + hours, "h"], [minutes, "m"]];
  return parts.flatMap(([n, unit]) => (n ? [`${n}${unit}`] : [])).join(" ");
}
function pollOf(parsed: Parsed, files: number): Extras | undefined {
  const choices = flagList(parsed, "poll").map((choice) => choice.trim());
  const given = flagString(parsed, "poll-for");
  if (!choices.length) return given === undefined ? undefined : usage("--poll-for needs a poll: give its choices with --poll");
  if (choices.length < 2 || choices.length > 4) usage(`a poll has 2 to 4 choices, this one ${choices.length}`);
  for (const [i, choice] of choices.entries()) if (!choice || choice.length > 25) usage(`choice ${i + 1} of the poll has ${choice.length} characters: X takes 1 to 25`);
  if (files) usage("a poll goes with no pictures and no video: leave out --media or --poll");
  const [, days, hours, minutes] = /^(?=\d)(?:(\d{1,3})d)?(?:(\d{1,3})h)?(?:(\d{1,5})m)?$/.exec(given ?? "1d") ?? usage(`'${given}' is no length of time: write 30m, 12h, 3d or 1d12h`);
  const length = Number(days ?? 0) * USUAL + Number(hours ?? 0) * 60 + Number(minutes ?? 0);
  if (length < LEAST || length > MOST) usage("a poll runs from 5 minutes to 7 days");
  const said = [[Math.floor(length / USUAL), "d"], [Math.floor((length % USUAL) / 60), "h"], [length % 60, "m"]].flatMap(([n, unit]) => (n ? [`${n}${unit}`] : [])).join(" ");
  return {
    fields: { poll: { choices, runs_for: said } },
    first: [],
    then: [
      `Press 'Add poll' in the row of small buttons under the text box${choices.length > 2 ? `, then 'Add choice' ${choices.length === 3 ? "once" : "twice"}` : ""}`,
      `Write into ${choices.map((choice, i) => `'Choice ${i + 1}': ${JSON.stringify(choice)}`).join("; ")}`,
      length === USUAL ? `The button below the choices says 'Ends in ${onButton(USUAL)}': leave it so` : `Press the button below the choices that says 'Ends in ${onButton(USUAL)}'. A calendar with a day and a time opens, set to one day from now: choose ${length % USUAL ? `the day and the time ${said} from now` : `the day ${length / USUAL} days from now and keep the time`}, and confirm. The button must then say 'Ends in ${onButton(length)}' (a minute less is the time that has passed)`,
    ],
    acts: {
      then: [press("Add poll", "Adds an empty poll to the post, not sent yet"), ...choices.slice(2).map(() => press("Add choice", "Adds one more empty choice to the poll")), ...choices.map((choice, i) => fill(new RegExp(`^Choice ${i + 1}( \\(optional\\))?$`), choice))],
      ...(length === USUAL ? {} : { leaves: `set 'Ends in ${onButton(USUAL)}' to ${said}` }),
    },
  };
}

/** A row of small buttons without words. X hides the row while a choice of a poll is empty, so this comes after the poll. */
const ICON = "At the right end of the row of small buttons under the text is an icon without words, an open lock with the label 'Who can reply: Everyone' (its tooltip and its accessible name). The row is hidden while a choice of a poll is empty";
function repliersOf(parsed: Parsed): Extras | undefined {
  const given = flagString(parsed, "who-can-reply");
  if (given === undefined) return undefined;
  const who = repliersNamed(given);
  return {
    fields: { who_can_reply: who.said },
    first: [],
    then: [who.policy ? `${ICON}. Press it and choose '${who.menu}'. If the menu has no such entry, X does not offer it to this account: stop and ask. The icon must then be labelled 'Who can reply: ${who.menu}'` : `${ICON}. It must be labelled 'Who can reply: Everyone'; if it is not, press it and choose 'Everyone'`],
    acts: { then: pick(/^Who can reply: /, who.policy ? who.menu : "Everyone", `choose who can reply: ${who.said}`) },
  };
}

async function communityOf(parsed: Parsed): Promise<Extras | undefined> {
  const given = flagString(parsed, "community");
  if (given === undefined) return undefined;
  if (flagString(parsed, "who-can-reply") !== undefined) usage("in a community its members can reply: leave out --who-can-reply or --community");
  const id = await communityId((input) => api.call("write-communities", input), given);
  const one = (await findCommunity((input) => api.call("write-community", input), id)) ?? noCommunity(id);
  if (one.role === "NonMember") fail("FORBIDDEN", `you are not a member of the community ${one.name}: only members can post there`, [`\`${BIN} communities view ${id}\` says whether you can join`]);
  const rules = dicts(one.community.rules).map((rule) => decode(str(rule.name)));
  return {
    fields: { community: { id, name: one.name, url: communityUrl(id), rules: rules.length ? rules : "none" } },
    first: [`Press the button at the top of the composer that says who sees the post ('Choose audience: Everyone'), and under 'My Communities' choose '${one.name}'. The button must show that name before you go on`],
    then: ["Compare the post with `rules` above: the moderators remove one that breaks them"],
    acts: { first: pick(/^Choose audience: /, one.name, "choose the community that sees the post", `Posting to ${one.name}`) },
  };
}

export async function extrasOf(parsed: Parsed, files: number): Promise<Extras> {
  // The plain checks first: they need no request.
  const plain = [pollOf(parsed, files), repliersOf(parsed)];
  const all = [await communityOf(parsed), ...plain].filter((one) => one !== undefined);
  return { fields: Object.assign({}, ...all.map((one) => one.fields)) as Output, first: all.flatMap((one) => one.first), then: all.flatMap((one) => one.then), acts: { first: all.flatMap((one) => one.acts.first ?? []), then: all.flatMap((one) => one.acts.then ?? []), leaves: all.map((one) => one.acts.leaves).find(Boolean) } };
}
