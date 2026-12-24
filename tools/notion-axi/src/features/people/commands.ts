import type { Group } from "axi-site-kit";
import { groupCreate, groupDelete, groupEdit, groupList, groupShow } from "./groups.ts";
import { get, guests, invite, link, linkSet, listPeople, remove, role, transfer } from "./members.ts";
import { archive, join, leave, restore, teamCreate, teamEdit, teamList, teamShow } from "./teams.ts";

const people: Group = {
  name: "people",
  summary: "Members, guests, groups and teamspaces of the workspace, and invitations",
  subcommands: {
    list: listPeople, get, guests, invite, role, remove, transfer, link, "link-set": linkSet,
    groups: groupList, group: groupShow, "group-create": groupCreate, "group-edit": groupEdit, "group-delete": groupDelete,
    teams: teamList, team: teamShow, "team-create": teamCreate, "team-edit": teamEdit, "team-join": join, "team-leave": leave, "team-archive": archive, "team-restore": restore,
  },
  fallback: "list",
};

export default people;
