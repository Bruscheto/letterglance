import { withTimestamps } from "./data.ts";
import type { SampleMessage } from "./data.ts";
import { build } from "./reducer.ts";
import type { ScenarioId } from "./reducer.ts";
import type { Settings } from "../shared/types.ts";

// One subject per message. These are fixtures, not generated classifications.
const notes = [
  [
    "Lena Park",
    "New proofs for the spring exhibition catalogue — final approval before Friday",
    "The printer needs your approval before 3 PM. Can we use the second cover?",
  ],
  ["Ben", "Coffee?", "Are you near Union Square this afternoon? I have your book."],
  [
    "City Arts & Cultural Partnerships Office",
    "Studio access for the April residency",
    "Please let us know which dates you plan to use the workshop.",
  ],
  ["Avery Patel", "Re: Friday's prototype walkthrough", "Could you send a recording to the team in London?"],
  ["Owen Brooks", "Flour delivery", "We have bread flour in stock again. Should I reserve two bags?"],
  ["Sana Ito", "Your seat at the ceramics workshop", "A seat just opened up. Let me know by noon if you'd like it."],
  ["Eva", "Keys", "Could you leave the spare set with the front desk?"],
  ["Hugo Martin", "Estimate for replacing the north window", "Are you available for the installer next Wednesday morning?"],
  ["Maryam Rashid", "Landing page feedback", "Please check the first paragraph. Can we cut the second sentence?"],
  ["Devon & Alex", "Where should we meet?", "The south entrance is closed. Does the east gate work for you?"],
  ["Rae Kim", "Q2 editorial calendar", "Please add the photography dates before our planning call."],
  ["Iris Nguyen", "Workshop attendance", "Can I put you down for the afternoon session?"],
  ["Max Foster", "Re: equipment return", "The courier can collect on Monday. Could you print the label?"],
  [
    "Morgan Jones",
    "Updated shipping address for order #1029",
    "Can you change the destination before dispatch? I've attached the correct address.",
  ],
  ["Jun Tan", "Audio files for the listening session", "Please check the levels on the last two takes."],
  ["Nora", "Dinner on Tuesday", "Would 7:30 work for you? I can make the reservation."],
  ["Cam Ellis", "Budget review", "Can you sign off on the revised production costs?"],
  ["Lee Morgan", "Open call shortlist", "We'd like to invite you to a short interview on Wednesday. Are you free at 10?"],
  ["Gabe Diaz", "Project handover notes", "Could you add the link to the final archive?"],
  ["Jules Walker", "Your library volunteer shift", "We need someone to cover the welcome desk on Saturday. Are you available?"],
  ["Anna Ross", "Studio insurance renewal", "Please check the equipment list before I send it to the broker."],
  ["Drew Smith", "Packaging test results", "The new paper tore at the corners. Can we order the heavier weight?"],
  ["Daria Lee", "Copy edits for the printed guide", "I highlighted two questions on page seven. Please review them today."],
  ["Taylor Reed", "Travel reimbursement", "Could you forward the return train ticket?"],
  ["Joy Hassan", "Meeting room change", "We moved to 4B. Could you let the presenters know?"],
  ["Rory Chan", "Samples for the market", "Do you have enough starter kits for twelve visitors?"],
  ["Elena Ruiz", "A reference for Sam", "Could you write a few lines about working with Sam last summer?"],
  ["Ari Kaplan", "Weekly sync", "Can we start fifteen minutes earlier this week?"],
  ["Lina Wu", "Poster credit", "How would you like your name to appear on the poster?"],
  ["Finn Avery", "Bike repair pickup", "Your wheel is ready. Can you collect it by Friday?"],
  ["Sasha Bell", "Re: design systems meetup", "Can you send me a short speaker bio and headshot?"],
  ["Mina Costa", "Invoice #806", "Please check the tax amount before we send this out."],
  ["Robin Cole", "Gallery door code change", "Could you call me before you come in tomorrow?"],
  ["Mika Reed", "Late checkout", "We can extend your stay until 2 PM. Let us know if you need it."],
  ["Casey Hall", "Final run of show", "Please choose a time for the microphone check."],
  ["Asha Kumar", "Winter planting day", "Are you still able to bring extra gloves?"],
  ["Chloe Smith", "Wholesale pricing for the new kits", "Can you quote us for a box of twenty?"],
  ["Kai Fisher", "Sound check", "Do you need another monitor on stage?"],
  ["Rin Scott", "Re: timeline for the identity refresh", "Please send the new logo files to the print shop."],
  ["Nat James", "Travel dates for the conference", "Can we book your room for both nights?"],
  ["Maya Yoon", "Intro to the new team", "Would you be comfortable leading the first exercise?"],
  ["Eli Moss", "Archive access", "Can you grant Jordan access to the working files?"],
  ["Amir Malik", "Order pickup time", "Could we pick up our order on Sunday morning instead?"],
  ["Val Lee", "Proof of enrollment", "Please send the signed form by the end of the week."],
  ["Theo Hill", "Lunch before the opening", "Are you free for lunch across the street at noon?"],
];

function sample([name, subject, snippet]: string[], i: number): SampleMessage {
  return {
    id: "letter-" + i,
    accountId: ["work", "personal", "shop"][i % 3],
    important: true,
    from: { name, email: "studio" + i + "@example.com" },
    subject,
    snippet,
    ago: (85 + i * 79) * 60000,
    body: ["Hi Alex,", snippet, "Thanks,\n" + name],
    ...(i % 5 === 0 && { attachment: "Notes-" + (i + 1) + ".pdf" }),
    ...(i % 7 === 0 && { starred: true }),
  };
}

export function round(scenario: ScenarioId, count: number, settings: Partial<Settings>) {
  const state = build(scenario);
  state.settings = { ...state.settings, ...settings };
  state.arriving = state.arriving.map((m) => ({ ...m, important: true }));
  if (scenario === "caught-up") return state;
  const main = ["m0", "m1", "m3", "m5", "m8"];
  state.messages = state.messages.filter((m) => main.indexOf(m.id) < count);
  state.messages.push(...withTimestamps(notes.slice(0, Math.max(0, count - main.length)).map(sample)));
  if (state.offline) for (const m of state.messages) m.receivedAt -= 47 * 60000;
  state.arriving = [...state.arriving, ...notes.map((note, i) => ({ ...sample(note, i + 100), ago: 0 }))];
  return state;
}
