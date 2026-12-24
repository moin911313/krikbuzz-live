export type Team = { name: string; players: string[] };

// Made-up players, so we never invent numbers about real people.
// They are in batting order. The last six also bowl.
const squads: Record<string, string[]> = {
  India: [
    'Arjun Mehra', 'Rohan Kapse', 'Vikram Sandhu', 'Kabir Nair', 'Dev Malhotra', 'Ishaan Rao',
    'Yash Thakkar', 'Imran Qazi', 'Karan Bhosle', 'Nikhil Joshi', 'Farhan Ali',
  ],
  Australia: [
    'Tom Brennan', 'Liam Carter', 'Noah Whitfield', 'Ethan Doyle', 'Lucas Hargreave', 'Ben Ashworth',
    'Max Sterling', 'Cooper Lane', 'Ryan Holt', 'Sam Pickett', 'Oscar Flynn',
  ],
};

// Every word that is part of a player's or a team's name. The commentary check uses it.
export const everyName = new Set(
  Object.entries(squads).flatMap(([team, players]) => [team, ...players.flatMap((name) => name.split(' '))]),
);

export function getTeam(name: string): Team {
  const players = squads[name] ?? Array.from({ length: 11 }, (_, i) => `${name} player ${i + 1}`);
  return { name, players };
}
