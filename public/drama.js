// What rivals and bots say during a match.
const LINES = {
  pip: { line: ['I did it? I DID it!'], hit: ['Ooh, nice one!'], cut: ['Sorry! Sorry.'], block: ['Is that allowed?'], win: ['I won?!'], lose: ['Good game! Again?'] },
  marlow: { line: ['The road led here.'], hit: ['Well travelled.'], cut: ['Just passing through.'], block: ['Detour.'], win: ['A fine journey.'], lose: ['Until next crossroads.'] },
  juniper: { line: ['Didn\u2019t see that, did you?'], hit: ['Cute. Watch your chips.'], cut: ['Yoink!'], block: ['Nuh-uh.'], win: ['Foxed!'], lose: ['I let you have that.'] },
  bastion: { line: ['The wall advances.'], hit: ['A crack. Only a crack.'], cut: ['Removed.'], block: ['You shall not.'], win: ['Unbroken.'], lose: ['...Breached.'] },
  volta: { line: ['Too slow!'], hit: ['Lucky spark.'], cut: ['Zap!'], block: ['Not today.'], win: ['Lightning fast!'], lose: ['Rematch. Now.'] },
  twins: { line: ['We planned that.'], hit: ['She saw it. He didn\u2019t.'], cut: ['Two pairs of eyes.'], block: ['Pinned.'], win: ['Two beats one.'], lose: ['Blame him.'] },
  nyx: { line: ['Night falls.'], hit: ['Interesting.'], cut: ['Vanished.'], block: ['I knew you would.'], win: ['Sleep well.'], lose: ['Dawn comes early.'] },
  architect: { line: ['As designed.'], hit: ['A flaw in the blueprint.'], cut: ['Demolished.'], block: ['I drew that wall.'], win: ['Flawless construction.'], lose: ['...Magnificent.'] },
  bot: { line: ['Boom!', 'Got one!'], hit: ['Nice line.', 'Uh oh.'], cut: ['Snip!'], block: ['Blocked!'], win: ['Good game!'], lose: ['Well played!'] },
};

export const EMOTES = ['👏', '😮', '😂', '🔥', '😈', '🤝'];

/** `event`: line | hit (the player scored) | cut | block | win | lose */
export function quip(who, event) {
  const list = (LINES[who] || LINES.bot)[event];
  return list[Math.floor(Math.random() * list.length)];
}
