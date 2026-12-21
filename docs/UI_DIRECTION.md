# UI direction (baseline, open to your input)

Status: proposal. Built in Task 11 after the backend and MCP server work. The code can be re-skinned later because every colour, font and radius comes from `src/styles/tokens.css`.

## Subject, audience, job
- **Subject:** Twiggy Genie, ordering food by conversation in six Indian cities.
- **Audience:** urban Indian users, mostly on phones, many with a diet or an allergy that makes a wrong dish matter.
- **Primary job:** get to a correct order in a few messages, and be able to trust it before pressing Place order.

## Concept: the order chit
Indian kitchens run on kitchen order tickets: the slip that is written, passed to the kitchen and stamped. The conversation stays a plain, quiet column. The cart is a **chit** that prints beside it, shows what was checked for you, and gets stamped when you confirm. The chit is the one memorable element; everything else stays disciplined.

## Design plan

### Colour (base palette)
| Name | Hex | Use |
|---|---|---|
| Counter | `#E3E8EB` | page background, a cool aluminium grey |
| Chit | `#FCFCFA` | chit paper and the chat surface |
| Ink | `#17283B` | text, ballpoint navy |
| Stamp | `#2B47B3` | primary actions, the CONFIRMED stamp, links |
| Turmeric | `#E5A512` | fill only, for "needs your approval" (text on it is Ink) |
| Rule | `#B9C3CA` | hairlines and the chit's perforation |

Two semantic marks follow Indian food-labelling convention and are used only on dishes: veg (green square with a dot, `#2F8F5B`) and non-veg (red-brown square with a triangle, `#C4382B`). The same red is used for blocked items and errors.

### Type
- **Schibsted Grotesk** for everything in the interface (400 and 600). Sans, slightly condensed, good at small sizes.
- **Courier Prime** only inside the chit (items, amounts, checks). Here the typewriter face is the subject, not a decoration.
- Scale: 14 / 16 / 20 / 28. Body 16 on 1.5; chat line length capped near 66 characters; chit 14 on 1.45 with amounts right-aligned. Sentence case everywhere.

### Layout (desktop, then phone)
```
+-----------+--------------------------------------+------------------+
| Twiggy    |  Genie                               |  /\/\/\/\/\/\/\  |
| Chat      |                                      |  Meghana Foods   |
| Orders    |  You: spicy veg dinner under 300     |  Bengaluru       |
| Profile   |                                      |  ---------------|
|           |  Genie: Two options fit. Paneer ...  |  2 x Paneer ..   |
|           |   > Checked 14 dishes, hid 5 (peanut)|     Tikka  280   |
|           |                                      |  ---------------|
|           |  [ message box                   ]   |  checks          |
|           |                                      |  v diet: veg     |
|           |                                      |  v no peanuts    |
|           |                                      |  Total      280  |
|           |                                      |  ETA     31 min  |
|           |                                      |  [Place order]   |
+-----------+--------------------------------------+------------------+
```
Left rail is narrow and text-only. Chat is left-aligned, no card around messages. The chit is sticky on the right with a perforated top edge.
On a phone the chat fills the screen and the chit becomes a bottom sheet with a one-line summary ("2 items, 280, 31 min") that opens on tap.

### Principles
1. One bold element: the chit. Everything else is plain type on flat surfaces.
2. Structure carries meaning: veg marks, strike-through on blocked dishes, ticks only where a check actually ran.
3. The tool trace is written for people: "Searched Bengaluru: 6 dishes fit, 5 hidden for your peanut allergy." Raw calls open on demand.
4. Motion only where something changes: the chit prints once when a preview is created, and a stamp lands once on confirmation. Nothing animates on load or hover. Both are instant under reduced motion.
5. Copy says what happened and what to do. No apologies, no filler. Buttons name the action: Place order, Change cart. The same word is used in the toast: Order placed.

### Copy samples
- Empty chat: "Say what you're craving. Genie already knows your diet and allergies."
- Blocked dish: "Lemon Rice has peanuts. You avoid them. Pick another dish."
- Over budget: "This is 450 and your budget is 400. Confirm again to continue."
- No safe option: "No Chinese dish here is soy free. Try South Indian or Biryani?"

## Review against the usual defaults
First pass was a cream paper background, a serif display and a terracotta stamp: the look that most generated pages share, and it made the chit feel like a pastiche. Changed to a cool grey counter with white paper, navy ink and a blue stamp, which also reads better on a phone in daylight. Other defaults rejected: small all-caps labels above sections (none used), the same rounded card for every block (the chit is square-cornered with a perforation; chat has no cards; only the input and buttons are rounded), monospace on every small label (monospace stays inside the chit), decorative gradients, scroll-triggered entrances.

## Quality floor
Responsive at 360, 768 and 1280 px; visible keyboard focus; contrast AA (Turmeric is never used for text); `prefers-reduced-motion` respected; touch targets at least 44 px; veg and non-veg are never signalled by colour alone (the inner shape differs: circle for veg, triangle for non-veg).

## When your input is needed
1. **Now, optional (2 minutes):** tell me anything you already know you want or hate: brand colours, apps you like the feel of, fonts, light or dark. I fold it into `tokens.css` before building.
2. **After Task 11 (end of Day 3):** the baseline will be live. Send screenshots or a list of what feels wrong ("too grey", "chit too busy"). One round of changes costs little because it touches tokens and a few components. Do this before Day 4 so evals and docs are not squeezed.
