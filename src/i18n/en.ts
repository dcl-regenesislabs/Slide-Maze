// English UI text: the source every other language is translated from (es.ts, pt.ts use the same keys).
// Labels that are also baked into sprites (Options, Close, menu items, HUD captions...) must match tools/i18n-sprites.py.
export const EN: Record<string, string> = {
  // ---- shared buttons
  'common.close': 'Close',
  'common.next': 'Next >',
  'common.prev': '< Prev',
  'common.options': 'Options',
  'common.lobby': 'Lobby',
  'common.restart': 'Restart',
  'common.backToEditor': 'Back to editor',

  // ---- top bar
  'hud.moves': 'MOVES',
  'hud.level': 'LEVEL',
  'hud.customLevel': 'CUSTOM LEVEL',
  'hud.time': 'TIME',
  'hud.points': 'POINTS',

  // ---- Options menu
  'menu.levels': 'Levels',
  'menu.hint': 'Hint',
  'menu.view3d': '3D view',
  'menu.topDown': 'Top-down view',
  'menu.sounds': 'Sounds',
  'menu.howToPlay': 'How to play',

  // ---- sound and language panels
  'sound.title': 'Sound',
  'sound.music': 'Music',
  'sound.effects': 'Effects',
  'sound.mute': 'Mute',
  'sound.unmute': 'Unmute',
  'lang.title': 'Language',
  'lang.followsDevice': 'Your Decentraland app language is {language}. To change it, go to Profile > Settings > Language > Select language.',

  // ---- level code (editor levels)
  'code.title': 'LEVEL CODE',
  'code.desc': 'Copy this and send it to review or tweak the level',
  'code.copy': 'Copy code',
  'code.copied': 'Copied!',

  // ---- level complete
  'complete.title': 'LEVEL COMPLETE!',
  'complete.moves': 'Moves  <b>{moves}</b>',
  'complete.time': 'Time  <b>{time}</b>',
  'complete.best': '   (best {best})',
  'complete.points': '+{points} pts',
  'complete.newBest': '   New best!',
  'complete.nextLevel': 'Next level',
  'complete.playAgain': 'Play again',

  // ---- my levels (editor)
  'mine.title.button': 'My levels',
  'mine.title': 'MY LEVELS',
  'mine.waiting': 'Talking to the server...',
  'mine.pick': 'Pick a level to keep editing.',
  'mine.none': 'No saved levels yet. Build one in the editor and press Save.',
  'mine.edit': 'Edit',
  'mine.delete': 'Delete',
  'mine.refresh': 'Refresh',
  'mine.connecting': 'Connecting to the server... try again in a moment.',
  'mine.asleep': 'The server is not answering yet. It can take about 15 seconds to wake up. Try again.',

  // ---- notices while playing
  'play.stuck': "This level can't be solved anymore",
  'play.exitUnlocked': 'Exit unlocked! Head for the door',
  'play.blocked': 'The way to the exit is blocked. Restart the level.',
  'play.levelDone': 'Level {level} complete!   {moves}   {time}   +{points} pts{best}',
  'play.newBest': '  New best!',
  'play.move': '{n} move',
  'play.moves': '{n} moves',
  'push.tap': 'Tap to push',

  // ---- hints
  'hint.tooBig': 'Hint: this level is too big to check from here.',
  'hint.unsolvable': 'The level cannot be finished from here. Press Restart.',
  'hint.done': 'Every plate is covered. Head for the door!',
  'hint.ring': 'Hint: stand on the ring and push the marked block. {togo}',
  'hint.ringTopDown': 'Hint: push the marked block away from the ring. {togo}',
  'hint.push': '{n} push to go.',
  'hint.pushes': '{n} pushes to go.',

  // ---- how to play
  'welcome.title': 'HOW TO PLAY',
  'welcome.push': 'Stand by the <b>orange block</b> and press <b>E</b> to push it.',
  'welcome.push.mobile': 'Stand by the <b>orange block</b> and tap the <b>block button</b>.',
  'welcome.slide': 'On the ice it keeps sliding until it hits something.',
  'welcome.goal': 'Get it onto the <b>glowing plate</b> in as <b>few moves</b> as you can!',

  // ---- first-visit tutorial
  'intro.greet.1': "Hey, you made it! I'm Juno. Our expedition came down into this frozen cave, and down here everything slides.",
  'intro.greet.2': "The cave is full of icy mazes. I'll show you how they work.",
  'intro.greet.3': "I'll open the LEVELS door for you. Meet me inside!",
  'intro.shot.1': "This is your first maze. Let me show you around!",
  'intro.shot.2': "This is an ice block. Push it and it slides until something stops it.",
  'intro.shot.3': "You need to push the block onto this plate on the ground.",
  'intro.shot.4': "Cover the plate and the exit opens. Walk through it to finish the level!",
  'intro.shot.5': "Your turn! Let's push that block together.",
  'intro.coach.nice': "Very good! You're almost done.",
  'intro.coach.topDown': "Psst... you can also switch to the top-down view from Options, to see the whole maze like this!",
  'intro.coach.exit': "You did it! The exit is open. Now walk through the door to finish the level.",
  'intro.coach.stuck': "Oops! That block can't reach the plate anymore. Press Restart and try again.",
  'intro.coach.topDownPush': "Tap the glowing block, then the arrow that points away from the glowing spot.",
  'intro.coach.ready': "That's the spot! Now {pushHow} to push the block.",
  'intro.coach.push1': "Go push the block! Walk up to the glowing spot against it.",
  'intro.coach.push2': "Now push it once more, onto the plate! Walk up to the glowing spot.",
  'intro.pushHow.mobile': "tap the cube button",
  'intro.pushHow.desktop': "press E",
  'intro.ok': "OK",
  'intro.letsGo': "Let's go!",

  // ---- lobby
  'lobby.signLevels': 'LEVELS',
  'lobby.signCommunity': 'COMMUNITY',
  'lobby.signLeaderboard': 'LEADERBOARD',
  'npc.talkTo': 'Talk to {name}',

  // ---- level names (official levels, by number)
  'level.1': 'First Slide',
  'level.2': 'Mind the Gap',
  'level.3': 'Two Plates',
  'level.4': 'Corner Pocket',
  'level.5': 'Plate Cluster',
  'level.6': 'Hole Maze',
  'level.7': 'The Big Room',
  'level.8': 'Soft Landing',
  'level.9': 'Fill the Gap',
  'level.10': 'Powder Run',
  'level.11': 'Sacrificial Wind',
  'level.12': 'Double Gap',
  'level.13': 'Cushioned Fall',
  'level.14': 'Gust and Gap',
  'level.15': 'Drift and Turn',
  'level.16': 'Wind Tunnel',
  'level.17': 'The Long Slide',

  // ---- NPCs
  'npc.juno.title': 'Expedition Explorer',
  'npc.juno.1.1': "Hey, you made it! I'm Juno. Our expedition came down into this cave to find out what's hidden inside.",
  'npc.juno.1.2': 'The whole place is a puzzle. Walk into a block to push it, and it keeps sliding until something stops it.',
  'npc.juno.1.3': 'Cover every plate with a block and the exit door opens. Easy... mostly. You can do this!',
  'npc.juno.2.1': "Stuck? Don't worry, everyone gets stuck down here. The Options menu has a hint button.",
  'npc.juno.2.2': "And if you push a block into a hole, just restart the level. I've done it a hundred times!",

  'npc.kade.title': 'Cave Expert (his words)',
  'npc.kade.1.1': "Ha! Look who finally showed up. I'm Kade. I've been through this cave so many times I could do it blindfolded.",
  'npc.kade.1.2': "Don't bother asking me for the way. I know every path, every block, every secret. You'd only slow me down.",
  'npc.kade.1.3': 'Go on, try the first level. I will watch. This is going to be great. Hahaha!',
  'npc.kade.2.1': 'Still here? I solved that one in my sleep. Slide the block, hit the plate, done. How hard can it be?',
  'npc.kade.2.2': "Smell that? That's the smell of someone about to restart a level. Hahaha!",
  'npc.kade.board.none.1': 'See that leaderboard over there? Top ten players, best scores first.',
  'npc.kade.board.none.2': "You're not on it. Not even a little. Hahaha! Finish a level and put your name up there... if you can.",
  'npc.kade.board.first.1': "WHAT? You're number one on the leaderboard?!",
  'npc.kade.board.first.2': "Beginner's luck. Next time I take that spot back. I know this cave better than anyone!",
  'npc.kade.board.other.1': 'Number {rank} on the leaderboard? Not bad... for a rookie.',
  'npc.kade.board.other.2': "Of course, I'd be number one if I felt like trying. I just don't need to prove anything. Hahaha!",

  'npc.bram.title': 'Stonemason',
  'npc.bram.1.1': "Name's Bram. Mason. Honest work.",
  'npc.bram.1.2': 'Whoever built these halls knew their stone. Look at those joints. Not a gap in them.',
  'npc.bram.1.3': "If you ever want a room of your own, come and find me. I'll show you how it's built.",
  'npc.bram.2.1': 'Good stone does not need talking about. Mind the edges, friend.'
}
