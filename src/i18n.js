/* mosaic.army — langues. Le français est la langue source ; ce fichier contient l'anglais.
   Clés « @… » : textes fixes de la page. Autres clés : la phrase française elle-même. */
(() => {
  const EN = {
    /* ---------- textes fixes ---------- */
    "@empty.t": "The walk hasn't started yet",
    "@empty.s": "Draw the first step", "@cta": "Contribute",
    "@start": "start", "@recent": "latest steps",
    "@intro.h": "Draw the next frame",
    "@intro.p": "The blue robot is only a guide: it shows the pose of your square, and it won't be in your drawing. Draw your step over it (or hide it), and the walk moves forward one step — forever.",
    "@num": "your frame will be #",
    "@leg.onion": "your previous steps (onion skin)", "@leg.guide": "pose guide: the robot is not published", "@lg.chain": "verify on the blockchain", "@gift.n": "+ an animated NFT of your series (its steps looping, as a GIF), included.", "ph:adresse Solana (facultatif)": "Solana address (optional)", "@wallet.n": "If you have a Solana wallet (Phantom…), your NFT goes straight into it. Otherwise leave it empty: we keep it for you, and you can claim it for 1 year by writing to contact@mosaic.army with your address.", "Cette adresse de portefeuille Solana ne semble pas valide.": "This Solana wallet address doesn't look valid.",
    "@zoom": "reset zoom",
    "@tool.pen": "pencil", "@tool.eraser": "eraser", "@tool.line": "line", "@tool.rect": "rectangle", "@tool.rectS": "rect.", "@tool.ellipse": "circle", "@tool.fill": "fill",
    "@tool.pick": "picker", "@tool.mirror": "mirror", "@tool.undo": "undo", "@tool.redo": "redo", "@tool.clear": "clear",
    "@h.pal": "Palette · 64 colours", "@h.size": "Brush size", "@h.view": "Display", "@onion.l": "onion skin of your previous steps",
    "@onion.none": "none", "@guide.l": "guide · pose", "@grid.l": "grid", "@h.pv": "Motion preview", "@pv.n": "your steps one after another, as in the walk",
    "@h.sig": "Signature", "@h.series": "Your series", "@nextBtn": "＋ draw the next step",
    "@series.n": "Draw several steps in a row and pay for them all at once. From 3 steps on, free mode unlocks.",
    "@pay.n": "Your steps take their reserved place in the loop once paid for.",
    "@top.h": "Favourites", "@top.p": "The walk's most loved steps. One heart per person per step — click a step to open its page.",
    "@about.h": "The first artwork<br>that will <em>never be finished</em>",
    "@about.h1": "A walk with a thousand hands",
    "@about.p1": "mosaic.army is an interactive, collective artwork. A character walks, and each of its steps is drawn by a different person. Like the Surrealists' exquisite corpse, everyone draws their step following only the robot: no one knows what the steps around theirs will look like.",
    "@about.h2": "How it works",
    "@about.ul": "<li>Every square of the walk has its pose, from 1 to 8. Draw your step in pixel art following the robot in the background: your square is held for you while you draw.</li><li>Eight people can draw at the same time. If the walk is full, you wait your turn in the queue — you can practise in the meantime.</li><li>An abandoned square shows the robot until someone takes it over: the walk never stops.</li><li>Draw several steps in a row if you like. From 3 on, take control: make the character dance, jump, fall — the only rule is that your last step returns to the guide's pose so the chain isn't broken.</li><li>Your first step costs <span class=\"unitPrice\">€2</span>, each following step of your series only <span class=\"nextPrice\">€1</span> — all in a single payment. Each step becomes your NFT, sent to your Solana wallet — or kept for you for 1 year if you don't have one yet. From 2 steps, your series also earns you an animated NFT: its steps looping, as a GIF.</li>",
    "@about.h3": "Who does it belong to?",
    "@about.p3": "Every frame is an NFT owned by the person who drew it. The work therefore belongs to all its creators at once, and to none of them in particular. To own it whole, you would have to buy back every one of its steps, one by one, from each of their authors — and meanwhile, new steps would keep being added. Does owning an artwork mean holding every piece of it, or being part of it?",
    "@about.h4": "A never-ending work",
    "@about.p4": "As long as it lives on a server, the walk goes on. It has no last frame, no completion date, no final version. Perhaps in a hundred years, strangers will still be adding a step.",
    "@cred.h": "Credits", "@cred.p": "Every hand in the walk, in order.",
    "@footer": "mosaic.army — every step is drawn by a different person.",
    "@consent.p": "mosaic.army uses Google Tag Manager to count its visits. Do you accept these audience measurement cookies?",
    "@consent.no": "Decline", "@consent.yes": "Accept",
    "@m.signed": "signed",
    "@email.n": "For your confirmation, and to claim your NFT if you don't enter a wallet. It's never displayed.",
    "@news.ok": "I'd like to receive occasional news from mosaic.army by email (unsubscribe at any time).",
    "@mock.n": "<b>Test mode —</b> payment is simulated, nothing is charged.",
    "@stripe.n": "Secure payment by Stripe. You'll come straight back here afterwards.",
    "@m.back": "Back to drawing", "@f.go": "see it in the walk", "@f.copy": "copy link", "@f.close": "Close",
    /* attributs */
    "ph:ton nom ou pseudo": "your name or nickname", "ph:ton e-mail": "your email",
    "title:Ouvrir la fiche de ce pas": "Open this step's page", "title:Pas précédent": "Previous step", "title:Pas suivant": "Next step",
    "title:Coup de cœur pour ce pas": "Heart this step", "title:Signaler ce pas": "Report this step", "title:Revenir au premier pas": "Back to the first step",
    "title:Se déplacer dans la marche": "Move through the walk", "title:Aller aux derniers pas": "Go to the latest steps",
    "title:Crayon (B)": "Pencil (B)", "title:Gomme (E)": "Eraser (E)", "title:Ligne droite (L)": "Straight line (L)", "title:Rectangle (R)": "Rectangle (R)",
    "title:Pot de peinture (G)": "Paint bucket (G)", "title:Pipette (I)": "Colour picker (I)", "title:Miroir horizontal (X)": "Horizontal mirror (X)",
    "title:Annuler (Ctrl+Z)": "Undo (Ctrl+Z)", "title:Rétablir (Ctrl+Maj+Z)": "Redo (Ctrl+Shift+Z)", "title:Tout effacer": "Clear everything",
    "title:Déplacer vers le haut (Maj + ↑)": "Move up (Shift + ↑)", "title:Déplacer vers le bas (Maj + ↓)": "Move down (Shift + ↓)",
    "title:Déplacer vers la gauche (Maj + ←)": "Move left (Shift + ←)", "title:Déplacer vers la droite (Maj + →)": "Move right (Shift + →)",
    "title:Déplacer vers le haut": "Move up", "title:Déplacer vers le bas": "Move down", "title:Déplacer vers la gauche": "Move left", "title:Déplacer vers la droite": "Move right",
    "title:Déplacer le dessin d'un pixel": "Move the drawing by one pixel", "title:blanc (fond)": "white (background)", "title:Retirer ce pas": "Remove this step",

    /* ---------- textes dynamiques ---------- */
    "une œuvre interactive qui ne sera jamais finie · un pas = {p}, les suivants {q}": "an interactive artwork that will never be finished · one step = {p}, the next ones {q}",
    "＋ dessiner le pas suivant ({p})": "＋ draw the next step ({p})",
    "{n} pas · ": "{n} steps · ", "{n} artiste · ": "{n} artist · ", "{n} artistes · ": "{n} artists · ",
    "{n} dessine en ce moment": "{n} drawing right now", "{n} dessinent en ce moment": "{n} drawing right now",
    "Aucun pas pour l'instant.": "No steps yet.", "Chargement de la marche…": "Loading the walk…",
    "pas {s} / {m} · par {name}": "step {s} / {m} · by {name}", "pas {s} / {m} · en attente d'un dessin": "step {s} / {m} · waiting for a drawing",
    "anonyme": "anonymous", "❚❚ pause": "❚❚ pause", "▶ lecture": "▶ play",
    "Connexion à la marche…": "Connecting to the walk…",
    "Tes {n} places sont réservées dans la marche": "Your {n} spots in the walk are reserved", "Ta place est réservée dans la marche": "Your spot in the walk is reserved",
    "Ta place est gardée pendant le paiement.": "Your place is held during payment.",
    "Elle reste à toi tant que tu dessines (pause de 5 min max).": "It stays yours while you draw (5-minute break max).",
    "La marche est pleine pour l'instant :": "The walk is full right now:", "tu es le prochain": "you're next", "tu es {n}e": "you're #{n}",
    "dans la file. Tu peux t'entraîner en attendant : ton dessin est gardé.": "in the queue. You can practise while you wait: your drawing is kept.",
    "Ta réservation a expiré. Reprends ton dessin pour obtenir une nouvelle case.": "Your reservation has expired. Carry on drawing to get a new square.",
    "Commence à dessiner : une case t'est réservée aussitôt.": "Start drawing: a square is reserved for you straight away.",
    "{n} personne dessine en ce moment.": "{n} person is drawing right now.", "{n} personnes dessinent en ce moment.": "{n} people are drawing right now.",
    "Clique encore sur « vider » pour tout effacer.": "Click “clear” again to erase everything.",
    "blanc, couleur du fond": "white, background colour", "couleur {h}": "colour {h}",
    "▶ jouer": "▶ play", "■ arrêter": "■ stop",
    "Retirer le pas {n}": "Remove step {n}", "· {n} pas en attente": "· {n} steps waiting", "· 1 pas en attente": "· 1 step waiting",
    "✦ Mode libre débloqué. Tes pas du milieu peuvent danser, sauter, tomber… Seule règle : ton dernier pas reprend la pose du robot, pour que la marche continue après toi.":
      "✦ Free mode unlocked. Your middle steps can dance, jump, fall… The only rule: your last step returns to the robot's pose, so the walk can carry on after you.",
    "+ mes {n} pas · {p}": "+ my {n} steps · {p}", "+ mon pas · {p}": "+ my step · {p}",
    "Dessine d'abord ce pas avant de passer au suivant.": "Draw this step first before moving on to the next.",
    "{n} pas maximum par série.": "{n} steps maximum per series.",
    "La case suivante vient d'être prise par quelqu'un : publie ta série maintenant, tu pourras en commencer une autre après.": "Someone just took the next square: publish your series now, you can start another one afterwards.",
    "Tu es dans la file d'attente : tu pourras continuer ta série dès qu'une place se libère.": "You're in the queue: you can carry on your series as soon as a place frees up.",
    "Mode libre débloqué ! Le calque montre maintenant tes propres pas.": "Free mode unlocked! The onion skin now shows your own steps.",
    "Pas {n} mis de côté. Le calque montre maintenant ton propre pas.": "Step {n} set aside. The onion skin now shows your own step.",
    "Tu as déjà signalé ce pas, merci.": "You've already reported this step, thank you.",
    "Merci. Ce pas est masqué en attendant la modération.": "Thank you. This step is hidden pending moderation.",
    "Merci, ce pas est signalé à la modération.": "Thank you, this step has been reported to moderation.",
    "Signaler ce pas comme choquant ? Clique encore sur ⚑ pour confirmer.": "Report this step as offensive? Click ⚑ again to confirm.",
    "Pas encore de coup de cœur. Mets la marche en pause et clique sur ♡ sous l'animation.": "No favourites yet. Pause the walk and click ♡ under the animation.",
    "pas {s} · ♥ {v}": "step {s} · ♥ {v}", "Personne pour l'instant.": "No one yet.",
    "paquet {p} / {n} · pas {a} à {z}": "pack {p} / {n} · steps {a} to {z}", "aucun pas pour l'instant": "no steps yet",
    "classement : n°{a} à {z}": "ranking: #{a} to #{z}", "pas encore de coup de cœur": "no hearts yet",
    "Pas encore de coup de cœur. Passe en « dans l'ordre » pour voter.": "No hearts yet. Switch to “in order” to vote.",
    "Ouvrir la fiche de ce pas": "Open this step's page", "Coup de cœur pour ce pas": "Heart this step",
    "en attente d'un dessin (pose {p}/8)": "waiting for a drawing (pose {p}/8)", "pas n°{s} · pose {p}/8": "step #{s} · pose {p}/8",
    "Des pas dessinés depuis {n} pays. Le classement des plus productifs :": "Steps drawn from {n} countries. The most productive ones:",
    "Des pas dessinés depuis {n} pays pour l'instant.": "Steps drawn from {n} country so far.",
    "Chaque pas garde la trace du pays d'où il a été dessiné. Le classement apparaîtra avec les premiers pas.": "Each step remembers the country it was drawn from. The ranking will appear with the first steps.",
    "{n} pas": "{n} steps",
    "@g.btn": "gallery · vote", "@g.btn2": "open the gallery and vote for every step →", "@c.h": "Countries on the move",
    "@g.back": "back to the walk", "@g.h": "Gallery", "@g.order": "in order", "@g.top": "most loved",
    "@g.p": "Every step, in packs of 8: one pack is a complete walk cycle, from pose 1 to pose 8. Give a heart to your favourites — click a drawing to open its page.",
    "@g.rand": "random", "@g.go": "go", "@g.hint": "← → on the keyboard · swipe on mobile",
    "ph:aller au pas n°": "go to step #",
    "title:Premier paquet": "First pack", "title:Paquet précédent": "Previous pack", "title:Paquet suivant": "Next pack", "title:Derniers pas": "Latest steps",
    "title:Ordre de la galerie": "Gallery order", "title:Aller au pas numéro": "Go to step number",
    "Coche la case des conditions de vente pour continuer.": "Tick the terms of sale box to continue.",
    "@lg.mentions": "legal notice", "@lg.cgv": "terms of sale", "@lg.privacy": "privacy",
    "@cgv.ok": "I accept the <a href=\"/cgv\" data-legal=\"cgv\">terms of sale</a> and ask for my step and my NFT to be delivered right away: I therefore waive my right of withdrawal.",
    "@m.p": "Preview: your steps in motion.",
    "Tu es toujours là ?": "Still there?", "Ta case a expiré": "Your square has expired", "Tu reprends ton dessin ?": "Pick up your drawing?",
    "Tes {n} places sont gardées encore ": "Your {n} spots are held for another ", "Ta place est gardée encore ": "Your spot is held for another ",
    ". Tu continues ton dessin, ou tu libères la case pour quelqu'un d'autre ?": ". Will you keep drawing, or free the square for someone else?",
    "Tu n'as pas dessiné depuis un moment, ta case a été libérée. Ton dessin est gardé : si tu continues, une nouvelle case t'est réservée.": "You haven't drawn for a while, so your square was freed. Your drawing is kept: if you carry on, a new square is reserved for you.",
    "Tu as une série de {n} pas en cours.": "You have a series of {n} steps in progress.", "Tu as un dessin en cours.": "You have a drawing in progress.",
    "Tu le reprends, ou tu recommences à zéro ?": "Pick it up, or start again from scratch?",
    "Je le reprends": "Pick it up", "Je recommence": "Start again", "Je continue": "Keep drawing", "Je laisse tomber": "Let it go",
    "C'est noté : ta case est libérée. Tu peux recommencer quand tu veux.": "Got it: your square is freed. You can start again whenever you like.",
    "Modifier le pas {n}": "Edit step {n}", "Revenir au pas en cours": "Back to the current step",
    "Tu modifies le pas {n} de ta série": "You're editing step {n} of your series",
    "← revenir au pas en cours": "← back to the current step", "＋ dessiner le pas suivant": "＋ draw the next step",
    "pas {a} / {z}": "step {a} / {z}",
    "@edit.back": "back to the current step", "@pv.full": "⛶ full screen", "@full.close": "close",
    "title:Aperçu en plein écran": "Full-screen preview",
    "Dessine au moins 2 pas pour créer une vidéo.": "Draw at least 2 steps to make a video.",
    "par {name}": "by {name}", "vidéo… {p} %": "video… {p}%",
    "Ta vidéo est prête ! Partage-la où tu veux.": "Your video is ready! Share it wherever you like.",
    "@pv.video": "⬇ download the video",
    "Pas de place à la suite pour l'instant : continue ta série, une place lui sera trouvée au moment de payer.": "No room right after yours for now: keep drawing your series, a place will be found for it at payment.",
    "image": "image", "vidéo": "video", "vidéo 10 s": "10 s video", "vidéo 20 s": "20 s video", "vidéo 30 s": "30 s video",
    "Partager ce moment de la marche": "Share this moment of the walk", "Partager ma série": "Share my series",
    "À partir du pas n°{s}. Une image de ce pas, ou une vidéo de la marche telle qu'elle défile.": "From step #{s}. An image of this step, or a video of the walk as it plays.",
    "Ton dessin, même sans l'avoir publié : la marche est aussi un bac à sable.": "Your drawing, even if you haven't published it: the walk is also a sandbox.",
    "Dessine d'abord ton pas.": "Draw your step first.",
    "Créer l'image": "Create the image", "Créer la vidéo": "Create the video",
    "Partager (Instagram, TikTok, Facebook…)": "Share (Instagram, TikTok, Facebook…)", "Enregistrer le fichier": "Save the file",
    "Choisis l'application dans la liste qui s'ouvre.": "Pick the app in the list that opens.",
    "Pour Instagram ou TikTok : envoie le fichier sur ton téléphone, puis publie-le depuis l'application. Facebook accepte aussi le lien du site.": "For Instagram or TikTok: send the file to your phone, then post it from the app. Facebook also accepts the website link.",
    "Une image 1080 × 1920, au format story.": "A 1080 × 1920 image, story format.",
    "Vertical 1080 × 1920, à 8 images par seconde. La création prend le temps de la vidéo.": "Vertical 1080 × 1920 at 8 frames per second. Creating it takes as long as the video lasts.",
    "Chargement des pas…": "Loading the steps…", "Création de la vidéo…": "Creating the video…",
    "pas {a} à {b}": "steps {a} to {b}",
    "mosaic.army — une marche infinie dessinée pas à pas par des inconnus. Ajoute le tien : {u}": "mosaic.army — an endless walk drawn step by step by strangers. Add yours: {u}",
    "⤴ partager (image ou vidéo)": "⤴ share (image or video)",
    "@share.short": "share", "@pv.share": "⤴ share my series",
    "title:Partager ce moment de la marche": "Share this moment of the walk",
    "Signe ton pas avec ton nom ou un pseudo : il apparaîtra dans la marche.": "Sign your step with your name or a nickname: it will appear in the walk.",
    "ph:ta signature : nom ou pseudo (obligatoire)": "your signature: name or nickname (required)",
    "ph:ton nom ou pseudo (obligatoire pour publier)": "your name or nickname (required to publish)",
    "@msig.n": "It appears with your step, in the credits and on your NFT.",
    "title:Ta signature, obligatoire": "Your signature, required",
    "n°{a}": "#{a}", "n°{a}–{z}": "#{a}–{z}", "Aucun résultat.": "No results.",
    "pas {s} / {m} · chargement…": "step {s} / {m} · loading…", "Chargement…": "Loading…",
    "pas n°{s} · par {name} — clique pour ouvrir sa fiche": "step #{s} · by {name} — click to open its page",
    "La frise se remplira pas à pas. Le prochain dessin, ce peut être le tien.": "The frieze will fill up step by step. The next drawing could be yours.",
    "{n} pas · fais glisser pour remonter le temps": "{n} steps · drag to travel back in time",
    "ton pas ici": "your step here", "dessiner →": "draw →",
    "le robot attend les prochains pas · dessine le tien !": "the robot is waiting for the next steps · draw yours!",
    "@fr.go.l": "go to step #", "@fr.go": "go", "Il n'y a pas encore de pas n°{s} : la marche en compte {n}.": "There's no step #{s} yet: the walk has {n}.",
    "@fr.img": "⤓ image", "@fr.fiche": "see its page",
    "Clique sur un pas pour l'enregistrer en image, ou en vidéo de 10, 20 ou 30 secondes à partir de lui.": "Click a step to save it as an image, or as a 10, 20 or 30-second video starting from it.",
    "en attente d'un dessin": "waiting for a drawing",
    "⤓ Enregistrer l'image": "⤓ Save the image", "⤓ Enregistrer la vidéo": "⤓ Save the video", "Préparation de la vidéo…": "Preparing the video…",
    "Partager mon dessin": "Share my drawing", "C'est enregistré dans tes téléchargements.": "Saved to your downloads.",
    "Dans la liste qui s'ouvre, choisis « Enregistrer » pour la garder dans tes photos, ou directement Instagram, TikTok…": "In the list that opens, choose “Save” to keep it in your photos, or Instagram, TikTok… directly.",
    "Une image verticale 1080 × 1920, au format story.": "A vertical 1080 × 1920 image, story format.",
    "Une vidéo verticale 1080 × 1920, au format story. Sa préparation prend environ {s} secondes.": "A vertical 1080 × 1920 video, story format. It takes about {s} seconds to prepare.",
    "@fr.start": "⇤ the beginning", "@fr.end": "the latest ⇥", "@fr.prev": "Back", "@fr.next": "Forward",
    "pas n°{s} · en attente d'un dessin": "step #{s} · waiting for a drawing", "pas n°{s}": "step #{s}",

    "@mv.h": "The whole walk",
    "@mv.p": "Every step, one after another, from the very first to the latest. Drag the frieze to travel back in time, click a step to save it as an image or a video.",
    "@mv.now": "go to the current step",
    "@cred.go": "search", "@cred.clear": "show all", "@cred.more": "show more",
    "ph:un nom ou un numéro de pas": "a name or a step number",
    "title:Zoomer": "Zoom in", "title:Dézoomer": "Zoom out", "title:Mosaïque de toute la marche": "Mosaic of the whole walk",
    "title:Chercher un nom ou un numéro de pas": "Search for a name or a step number",
    "Pas n°{s}": "Step #{s}", "dessiné par ": "drawn by ", " · {d} · pose {p}/8 · ♥ {v}": " · {d} · pose {p}/8 · ♥ {v}",
    "Ce pas est un NFT qui appartient à son auteur.": "This step is an NFT owned by its author.",
    "Cette case attend encore son dessin (pose {p}/8) : c'est le robot qui marche à sa place.": "This square is still waiting for its drawing (pose {p}/8): the robot walks in its place.",
    "▶ voir le mouvement": "▶ see the movement", "Lien copié : {u}": "Link copied: {u}",
    "⚑ signaler": "⚑ report", "⚑ confirmer le signalement": "⚑ confirm the report",
    "vidéo pour Instagram": "video for Instagram", "création de la vidéo…": "creating the video…",
    "Ton navigateur ne sait pas créer de vidéo. Essaie avec Chrome, Safari ou Firefox récents.": "Your browser can't create videos. Try a recent Chrome, Safari or Firefox.",
    "pas n°{s} · par {name}": "step #{s} · by {name}",
    "Vidéo au format WebM : pour Instagram, ouvre-la depuis ton téléphone ou convertis-la en MP4.": "The video is in WebM format: for Instagram, open it on your phone or convert it to MP4.",
    "La vidéo n'a pas pu être créée : {e}": "The video couldn't be created: {e}",
    "Ta frame est vide : dessine ton pas d'abord.": "Your frame is empty: draw your step first.",
    "Les contributions ne sont pas encore ouvertes. Reviens très vite !": "Contributions aren't open yet. Come back very soon!",
    "La marche ne répond pas pour l'instant, réessaie dans un instant.": "The walk isn't responding right now, try again in a moment.",
    "Tu es le prochain dans la file : tu pourras publier dès qu'une case se libère. Ton dessin est gardé.": "You're next in the queue: you can publish as soon as a square frees up. Your drawing is kept.",
    "Tu es {n}e dans la file : tu pourras publier dès qu'une case se libère. Ton dessin est gardé.": "You're #{n} in the queue: you can publish as soon as a square frees up. Your drawing is kept.",
    "Les cases qui suivent la tienne ont été prises : retire un pas de ta série ou publie-la en plusieurs fois.": "The squares after yours have been taken: remove a step from your series or publish it in several goes.",
    "Impossible de réserver ta case pour l'instant, réessaie.": "Couldn't reserve your square right now, please try again.",
    "Tes pas dans la marche": "Your steps in the walk", "Ton pas dans la marche": "Your step in the walk",
    "Tes {n} pas": "Your {n} steps", "Ton pas": "Your step",
    "Simuler le paiement": "Simulate payment", "Payer {p}": "Pay {p}", "Un instant…": "One moment…",
    "Ton dernier pas reprend-il la pose {p}/8 (en bleu) ?": "Does your last step return to pose {p}/8 (in blue)?",
    "Merci ! Tes {n} pas sont dans la marche.": "Thank you! Your {n} steps are in the walk.", "Merci ! Ton pas est dans la marche.": "Thank you! Your step is in the walk.",
    "← revenir à la fiche": "← back to the step", "Fermer": "Close",
    "@stripe.h": "Secure payment", "@stripe.close": "← back to drawing", "@stripe.load": "Loading payment…", "Chargement du paiement…": "Loading payment…",
    "Le paiement n'a pas pu se charger. Vérifie ta connexion et réessaie.": "The payment couldn't load. Check your connection and try again.",
    "⤴ partager ma série": "⤴ share my series", "⤴ partager mon dessin": "⤴ share my drawing",
    "Merci ! Tes pas n°{a} à {z} sont dans la marche.": "Thank you! Your steps #{a} to #{z} are in the walk.",
    "Tes pas n°{a} à {z} sont dans la marche ! Crée la vidéo de ta série pour la partager en story.": "Your steps #{a} to #{z} are in the walk! Create the video of your series to share it in your story.",
    " Tes NFT arrivent par e-mail.": " Your NFTs are on their way by email.", " Ton NFT arrive par e-mail.": " Your NFT is on its way by email.",
    " On garde ton NFT pour toi : réclame-le quand tu veux, pendant 1 an, en écrivant à contact@mosaic.army avec ton adresse Solana.": " We're keeping your NFT for you: claim it whenever you like, for 1 year, by writing to contact@mosaic.army with your Solana address.", " On garde tes NFT pour toi : réclame-les quand tu veux, pendant 1 an, en écrivant à contact@mosaic.army avec ton adresse Solana.": " We're keeping your NFTs for you: claim them whenever you like, for 1 year, by writing to contact@mosaic.army with your Solana address.",
    " Ton NFT arrive dans ton portefeuille Solana d'ici quelques minutes.": " Your NFT will land in your Solana wallet within a few minutes.", " Tes NFT arrivent dans ton portefeuille Solana d'ici quelques minutes.": " Your NFTs will land in your Solana wallet within a few minutes.",
    "Ton NFT arrive dans ton portefeuille Solana d'ici quelques minutes.": "Your NFT will land in your Solana wallet within a few minutes.", "Tes NFT arrivent dans ton portefeuille Solana d'ici quelques minutes.": "Your NFTs will land in your Solana wallet within a few minutes.",
    "Ton pas est dans la marche ! Crée sa vidéo pour la partager en story.": "Your step is in the walk! Create its video to share it in your story.",
    "Indique ton e-mail pour recevoir ton NFT.": "Enter your email to receive your NFT.", "Cet e-mail ne semble pas valide.": "This email doesn't look valid.",
    "Coche la case « Vérifiez que vous êtes humain » juste au-dessus, puis réessaie.": "Tick the “Verify you are human” box just above, then try again.",
    "Paiement annulé : ton dessin t'attend toujours.": "Payment cancelled: your drawing is still waiting for you.",
    "Paiement reçu, tes pas entrent dans la marche…": "Payment received, your steps are joining the walk…",
    "Ce paiement a expiré. Ton dessin est toujours là.": "This payment has expired. Your drawing is still here.",
    "Paiement bien reçu ; tes pas apparaîtront dans la marche d'ici quelques minutes.": "Payment received; your steps will appear in the walk within a few minutes.",
    "La marche ne répond pas pour l'instant…": "The walk isn't responding right now…",
    "Les contributions ouvrent bientôt : tu peux déjà dessiner, ton dessin est gardé dans ce navigateur.": "Contributions open soon: you can already draw, your drawing is kept in this browser.",
    /* prototype */
    "Prototype : ton e-mail n'est pas enregistré et aucun NFT n'est créé.": "Prototype: your email isn't stored and no NFT is created.",
    "<b>Prototype —</b> sur le vrai site, cette étape comprend la vérification anti-robots, le paiement sécurisé (Stripe) et l'envoi de ton NFT par e-mail (Crossmint). Ici, rien n'est encaissé.":
      "<b>Prototype —</b> on the real site, this step includes the anti-bot check, secure payment (Stripe) and your NFT being sent by email (Crossmint). Nothing is charged here.",
    "Connecte-toi à claude.ai pour participer.": "Sign in to claude.ai to take part.",
    "Ta case n'est plus réservée : reprends ton dessin pour en obtenir une nouvelle.": "Your square is no longer reserved: carry on drawing to get a new one.",
    "Une de tes cases vient d'être prise : réessaie, une nouvelle case va t'être donnée.": "One of your squares was just taken: try again, you'll be given a new one.",
    "Ta part de la marche est pleine pour ce prototype.": "Your share of the walk is full for this prototype.",
    "Ton accès ne permet pas de publier (il faut être contributeur).": "Your access doesn't allow publishing (you need to be a contributor).",
    "La publication a échoué, réessaie.": "Publishing failed, please try again.",
    "Connecte-toi pour donner un cœur.": "Sign in to give a heart.", "Connecte-toi pour signaler un pas.": "Sign in to report a step.",
    "le téléchargement n'est pas disponible ici": "downloading isn't available here",
    "La marche ne répond pas pour l'instant.": "The walk isn't responding right now.",
    "robot guide · masquer": "guide robot · hide", "afficher le robot guide": "show the guide robot",
  };

  const FR_TERRITORIES = ["FR","GP","MQ","GF","RE","YT","PM","NC","PF","WF","BL","MF","TF"];
  let lang = "fr";
  const t = (fr, p) => {
    let s = lang === "en" && EN[fr] != null ? EN[fr] : fr;
    if (p) s = s.replace(/\{(\w+)\}/g, (m, k) => (p[k] != null ? p[k] : m));
    return s;
  };
  function applyStatic(root){
    root = root || document;
    root.querySelectorAll("[data-i18n]").forEach(el => {
      if (el.dataset.fr === undefined) el.dataset.fr = el.innerHTML;
      const en = EN["@" + el.dataset.i18n];
      el.innerHTML = lang === "en" && en != null ? en : el.dataset.fr;
    });
    root.querySelectorAll("[data-i18n-ph]").forEach(el => {
      if (el.dataset.frPh === undefined) el.dataset.frPh = el.placeholder;
      const en = EN["ph:" + el.dataset.frPh];
      el.placeholder = lang === "en" && en != null ? en : el.dataset.frPh;
    });
    root.querySelectorAll("[title],[aria-label]").forEach(el => {
      for (const attr of ["title", "aria-label"]){
        if (!el.hasAttribute(attr)) continue;
        const key = "fr" + attr.replace("-l", "L");
        if (el.dataset[key] === undefined) el.dataset[key] = el.getAttribute(attr);
        const fr = el.dataset[key], en = EN["title:" + fr];
        el.setAttribute(attr, lang === "en" && en != null ? en : fr);
      }
    });
    document.documentElement.lang = lang;
  }
  /** Langue au premier affichage : choix mémorisé > pays de la connexion > langue du navigateur. */
  function detect(country){
    try { const s = localStorage.getItem("mosaic-lang"); if (s === "fr" || s === "en") return s; } catch(e){}
    if (/^\/en(\/|$)/.test(location.pathname)) return "en";   // lien partagé en anglais : mosaic.army/en
    if (country) return FR_TERRITORIES.includes(String(country).toUpperCase()) ? "fr" : "en";
    return /^fr\b/i.test(navigator.language || "") ? "fr" : "en";
  }
  window.I18N = {
    t, applyStatic, detect,
    get lang(){ return lang; },
    set(l, remember){ lang = l === "en" ? "en" : "fr"; if (remember){ try { localStorage.setItem("mosaic-lang", lang); } catch(e){} } applyStatic(); },
    remembered(){ try { return localStorage.getItem("mosaic-lang"); } catch(e){ return null; } },
    locale(){ return lang === "en" ? "en-GB" : "fr-FR"; },
  };
  lang = detect(null);
})();
