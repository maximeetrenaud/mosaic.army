/* mosaic.army — pages légales (français / anglais).
   Les informations sur l'éditeur ({name}, {address}…) viennent de config.php (rubrique « legal ») :
   elles ne sont jamais écrites dans le code publié sur GitHub.
   Modèle à faire relire : ce texte n'est pas un conseil juridique. */
(() => {
  const FR = {
    mentions: { title: "Mentions légales", html: `
<h3>Éditrice du site</h3>
<p>{site} est édité par <b>{name}</b>, {status}.<br>Adresse : {address}<br>SIRET : {siret}{vatno}<br>Contact : {email}</p>
<p>Directrice de la publication : {name}.</p>
<h3>Hébergement</h3>
<p>OVH SAS — 2 rue Kellermann, 59100 Roubaix, France — www.ovhcloud.com</p>
<h3>L'œuvre et les droits</h3>
<p>mosaic.army est une œuvre collective et interactive. Le concept, le robot-guide, la mise en page et le code du site appartiennent à l'éditeur.</p>
<p>Chaque pas reste la création de la personne qui l'a dessiné. En publiant un pas, son auteur accorde à l'éditeur, gratuitement et pour toute la durée des droits d'auteur, le droit non exclusif de l'afficher, de le reproduire et de le diffuser dans le monde entier au sein de l'œuvre mosaic.army (site, vidéos, images, expositions, communication autour de l'œuvre). L'auteur garde le droit d'utiliser son propre dessin comme il le souhaite.</p>
<h3>Signaler un contenu</h3>
<p>Chaque pas peut être signalé avec le bouton ⚑. Un pas signalé plusieurs fois est masqué en attendant la décision de l'éditeur. Tu peux aussi écrire à {email}.</p>` },

    cgv: { title: "Conditions générales de vente", html: `
<p>Les présentes conditions s'appliquent à tout achat sur {site}, entre {name}, {status}, SIRET {siret}, {address}, ci-après « l'éditeur », et toute personne qui ajoute un pas à la marche, ci-après « l'auteur ».</p>
<h3>1. Ce qui est vendu</h3>
<p>Un « pas » est une contribution numérique : l'auteur dessine une image en pixel art, qui prend place dans la boucle de marche mosaic.army, et reçoit en échange un jeton numérique (NFT) qui représente ce pas.</p>
<h3>2. Prix</h3>
<p>Le premier pas d'une série coûte <b>{price}</b> TTC, chaque pas suivant de la même série <b>{next}</b> TTC. {vat}. Une série se règle en un seul paiement, dont le total est affiché avant de payer.</p>
<h3>3. Commande et paiement</h3>
<p>L'auteur dessine un ou plusieurs pas, indique son e-mail, accepte les présentes conditions, puis paie en ligne par l'intermédiaire de Stripe. L'éditeur n'a jamais accès aux données bancaires. La commande est conclue dès que Stripe confirme le paiement.</p>
<h3>4. Exécution immédiate</h3>
<p>Dès le paiement confirmé, le pas est placé dans la marche. Le NFT est créé sur la blockchain {chain} (NFT « compressé »), par l'éditeur ou par l'intermédiaire de son prestataire technique, directement dans le portefeuille Solana indiqué par l'auteur : au moment de la commande, ou plus tard par le lien reçu par e-mail. L'exactitude de cette adresse relève de la responsabilité de l'auteur, un envoi sur la blockchain ne pouvant pas être annulé.</p>
<p>Au moment du paiement, l'auteur peut cocher la case « Je ne veux pas de NFT » : il laisse alors le NFT de son pas à l'éditeur, qui en devient propriétaire et peut le conserver, l'offrir ou le vendre ; son pas reste dans la marche, avec sa signature.</p>
<p>Sinon, si l'auteur n'indique pas d'adresse, il reçoit par e-mail un lien personnel qui lui permet de récupérer son NFT <b>pendant trois mois à compter de son achat</b> (un an pour les achats effectués avant le 11 décembre 2026) : il lui suffit d'y indiquer l'adresse d'un portefeuille Solana dont il a le contrôle, et le NFT y est alors envoyé. En attendant, le NFT peut être créé dès l'achat et conservé par l'éditeur, pour le compte de l'auteur, dans un portefeuille de l'éditeur : l'éditeur s'engage à ne pas le vendre ni le céder, et à le transférer à l'auteur dès qu'il le réclame. Ce lien est personnel : l'auteur est responsable de sa conservation. Passé ce délai, le NFT non réclamé est conservé ou créé dans un portefeuille de l'éditeur et devient sa propriété : l'éditeur peut alors le conserver, l'offrir ou le vendre.</p>
<p>Dans ces deux cas (NFT laissé ou non réclamé), l'auteur accorde à l'éditeur, gratuitement et pour toute la durée des droits d'auteur, le droit non exclusif de reproduire son dessin dans ce NFT et de céder ce NFT à un tiers. La cession d'un NFT ne transfère pas les droits d'auteur sur le dessin : l'auteur garde la paternité de son pas et le droit d'utiliser son dessin comme il le souhaite. Dans tous les cas, le pas reste dans la marche avec la signature de son auteur.</p>
<p>Chaque pas donne lieu à son propre NFT. Pour une série d'au moins 2 pas, un NFT supplémentaire est offert : une image animée (GIF) qui montre les pas de la série en boucle. Il est envoyé de la même façon, à la même adresse.</p>
<p>Chaque NFT indique une redevance de {royalty} % sur ses reventes, versée à l'éditeur. Elle est inscrite dans le NFT selon l'usage de la blockchain Solana, mais son paiement dépend des plateformes de revente, qui peuvent ne pas l'appliquer.</p>
<p><b>Bêta.</b> Pendant la phase de bêta, l'auteur peut demander à modifier son pas en écrivant à {mailNft}. Si l'éditeur l'accepte, il lui adresse un lien de correction valable 7 jours. La correction remplace le dessin dans la marche et l'image de son NFT ; la case, la pose et la signature ne changent pas. L'éditeur reste libre de refuser une modification, notamment lorsque le NFT a changé de propriétaire.</p>
<p><b>Dessin non conforme.</b> Si un pas ne respecte pas les règles de contenu sans être manifestement illicite, l'éditeur peut le masquer et proposer à son auteur, par e-mail, de le corriger dans un délai de 7 jours. Si la correction est jugée conforme, le pas est rétabli à sa place. À défaut de correction conforme dans ce délai, le pas est retiré, sans remboursement. Les contenus manifestement illicites sont retirés sans délai.</p>
<h3>5. Droit de rétractation</h3>
<p>Il s'agit d'un contenu numérique fourni sans support matériel, dont l'exécution commence immédiatement. Conformément à l'article L221-28, 13° du Code de la consommation, <b>l'auteur demande expressément cette exécution immédiate et renonce à son droit de rétractation</b>, en cochant la case prévue avant le paiement.</p>
<h3>6. Règles de contenu</h3>
<p>Sont interdits : les contenus illégaux, haineux, violents, pornographiques, qui portent atteinte aux droits d'autrui (personnages, marques, œuvres protégées) ou à la vie privée. L'éditeur peut retirer de la marche un pas qui enfreint ces règles, sans remboursement ; la case est alors rendue au robot. L'image du pas cesse alors d'être affichée, y compris dans le NFT qui la représente. <b>Dans les cas graves</b> (contenu illégal, haineux, pornographique ou portant atteinte à autrui), l'éditeur peut en outre <b>détruire le NFT</b> correspondant, de façon définitive et sans remboursement. En acceptant les présentes conditions, l'auteur y consent.</p>
<h3>7. Le NFT</h3>
<p>Le NFT est un certificat numérique enregistré sur la blockchain {chain}. Il ne constitue ni un investissement ni un produit financier : aucune valeur ni revente n'est garantie. Il donne la propriété du jeton, pas la propriété de l'œuvre mosaic.army entière.</p>
<h3>8. Une œuvre sans fin</h3>
<p>mosaic.army est conçue pour durer aussi longtemps que possible, mais l'éditeur ne peut pas garantir la disponibilité permanente du site. Le NFT, lui, reste sur la blockchain indépendamment du site, sauf destruction prévue à l'article 6.</p>
<h3>9. Réclamations et médiation</h3>
<p>Pour toute question ou réclamation : {email}. En cas de litige non résolu, l'auteur peut recourir gratuitement au médiateur de la consommation : {mediator}.</p>
<h3>10. Droit applicable</h3>
<p>Ces conditions sont soumises au droit français.</p>` },

    privacy: { title: "Confidentialité", html: `
<p>Responsable du traitement : {name}, {address} — {email}.</p>
<h3>Ce que le site enregistre</h3>
<ul>
<li><b>Ta signature</b> (facultative) : affichée publiquement avec ton pas, dans les crédits et sur le NFT.</li>
<li><b>Ton e-mail</b> : sert à te contacter au sujet de ta commande et à t'envoyer le lien pour récupérer ton NFT. Il n'est jamais affiché ni vendu. Si tu as coché la case prévue, il sert aussi à t'envoyer de temps en temps des nouvelles de mosaic.army : chaque e-mail permet de se désinscrire, et tu peux retirer ton accord à tout moment en écrivant à {email}.</li>
<li><b>Ton adresse de portefeuille Solana</b> (facultative) : sert uniquement à t'envoyer ton NFT. Comme tout ce qui est inscrit sur la blockchain, elle devient publique en tant que propriétaire du NFT.</li>
<li><b>Ton pays</b>, déduit de ton adresse IP au moment du paiement : affiché avec ton pas et dans le classement des pays. Ton adresse IP elle-même n'est pas publiée.</li>
<li><b>Ton adresse IP</b> : utilisée brièvement pour la sécurité (réservation des cases, limites anti-abus), puis effacée.</li>
<li><b>Le paiement</b> est traité par Stripe : le site ne voit jamais ta carte.</li>
<li><b>Ton navigateur</b> garde ton brouillon, ta langue et un identifiant anonyme (stockage local), pour que tu retrouves ton dessin.</li>
</ul>
<h3>Services utilisés</h3>
<p>OVH (hébergement, France), Stripe (paiement), Crossmint (NFT, jusqu'au passage à la création par le site), Cloudflare Turnstile (vérification anti-robots), et Google Tag Manager pour les statistiques, seulement si tu acceptes les cookies. Certains de ces services peuvent traiter des données hors de l'Union européenne, avec les garanties prévues par le RGPD.</p>
<h3>Durées de conservation</h3>
<p>Les pas, signatures et pays restent liés à l'œuvre tant qu'elle existe. Les e-mails et données de paiement sont conservés le temps nécessaire à l'envoi ou à la réclamation du NFT (trois mois, un an pour les achats antérieurs au 11 décembre 2026) et aux obligations comptables (10 ans pour les pièces comptables).</p>
<h3>Tes droits</h3>
<p>Tu peux demander l'accès, la rectification ou l'effacement de tes données, ou t'opposer à leur traitement, en écrivant à {email}. Effacer ta signature est toujours possible. Le NFT, inscrit sur la blockchain, ne peut pas être supprimé. Tu peux aussi saisir la CNIL (www.cnil.fr).</p>` },
  };

  const EN = {
    mentions: { title: "Legal notice", html: `
<h3>Publisher</h3>
<p>{site} is published by <b>{name}</b>, {status}.<br>Address: {address}<br>SIRET: {siret}{vatno}<br>Contact: {email}</p>
<p>Publication director: {name}.</p>
<h3>Hosting</h3>
<p>OVH SAS — 2 rue Kellermann, 59100 Roubaix, France — www.ovhcloud.com</p>
<h3>The artwork and rights</h3>
<p>mosaic.army is a collective, interactive artwork. The concept, the guide robot, the layout and the website code belong to the publisher.</p>
<p>Each step remains the creation of the person who drew it. By publishing a step, its author grants the publisher, free of charge and for the full term of copyright, the non-exclusive, worldwide right to display, reproduce and share it as part of the mosaic.army artwork (website, videos, images, exhibitions, communication about the work). Authors remain free to use their own drawing as they wish.</p>
<h3>Report content</h3>
<p>Any step can be reported with the ⚑ button. A step reported several times is hidden until the publisher reviews it. You can also write to {email}.</p>` },

    cgv: { title: "Terms of sale", html: `
<p>These terms apply to any purchase on {site}, between {name}, {status}, SIRET {siret}, {address}, hereinafter “the publisher”, and anyone who adds a step to the walk, hereinafter “the author”.</p>
<h3>1. What is sold</h3>
<p>A “step” is a digital contribution: the author draws a pixel-art image, which takes its place in the mosaic.army walk cycle, and receives in return a digital token (NFT) representing that step.</p>
<h3>2. Price</h3>
<p>The first step of a series costs <b>{price}</b>, each following step of the same series <b>{next}</b>, taxes included. {vat}. A series is paid in a single payment, whose total is shown before paying.</p>
<h3>3. Order and payment</h3>
<p>The author draws one or more steps, enters an email address, accepts these terms, then pays online through Stripe. The publisher never has access to card details. The order is concluded as soon as Stripe confirms the payment.</p>
<h3>4. Immediate performance</h3>
<p>As soon as payment is confirmed, the step is placed in the walk. The NFT is created on the {chain} blockchain (as a “compressed” NFT), by the publisher or through its technical provider, directly in the Solana wallet given by the author: when ordering, or later through the link received by email. The author is responsible for that address being correct, as a transfer on the blockchain cannot be reversed.</p>
<p>At checkout, the author may tick the box “I don't want an NFT”: they then leave their step's NFT to the publisher, which becomes its owner and may keep, give away or sell it; their step stays in the walk, with their signature.</p>
<p>Otherwise, if the author provides no address, they receive by email a personal link that lets them claim their NFT <b>for three months from the purchase</b> (one year for purchases made before December 11, 2026): they simply enter the address of a Solana wallet they control, and the NFT is then sent to it. Until then, the NFT may be created at purchase and held by the publisher on the author's behalf in a publisher's wallet: the publisher undertakes not to sell or transfer it to anyone else, and to transfer it to the author as soon as they claim it. This link is personal: the author is responsible for keeping it. After this period, an unclaimed NFT is kept or created in a wallet of the publisher and becomes its property: the publisher may then keep, give away or sell it.</p>
<p>In both cases (NFT left or unclaimed), the author grants the publisher, free of charge and for the full term of copyright, the non-exclusive right to reproduce their drawing in this NFT and to transfer this NFT to a third party. Transferring an NFT does not transfer the copyright in the drawing: the author remains credited for their step and keeps the right to use their drawing as they wish. In all cases, the step stays in the walk with its author's signature.</p>
<p>Each step gives rise to its own NFT. For a series of at least 2 steps, an additional NFT is included free of charge: an animated image (GIF) showing the steps of the series in a loop. It is sent in the same way, to the same address.</p>
<p>Each NFT specifies a royalty of {royalty}% on its resales, paid to the publisher. It is recorded in the NFT according to Solana blockchain practice, but its payment depends on the resale platforms, which may not apply it.</p>
<p><b>Beta.</b> During the beta phase, the author can ask to change their step by writing to {mailNft}. If the publisher agrees, it sends them a fix link valid for 7 days. The fix replaces the drawing in the walk and the image of its NFT; the square, the pose and the signature do not change. The publisher remains free to refuse a change, in particular when the NFT has changed hands.</p>
<p><b>Non-compliant drawing.</b> If a step breaks the content rules without being manifestly unlawful, the publisher may hide it and offer its author, by email, to fix it within 7 days. If the fix is deemed compliant, the step is restored to its place. Without a compliant fix within that period, the step is removed, without refund. Manifestly unlawful content is removed without delay.</p>
<h3>5. Right of withdrawal</h3>
<p>This is digital content supplied without a physical medium, whose performance begins immediately. In accordance with article L221-28, 13° of the French Consumer Code, <b>the author expressly requests immediate performance and waives the right of withdrawal</b> by ticking the box provided before payment.</p>
<h3>6. Content rules</h3>
<p>Prohibited: illegal, hateful, violent or pornographic content, and content that infringes the rights of others (characters, brands, protected works) or their privacy. The publisher may remove a step that breaks these rules from the walk, without refund; the square then goes back to the robot. The step's image is then no longer displayed, including in the NFT that represents it. <b>In serious cases</b> (illegal, hateful or pornographic content, or content that harms others), the publisher may also <b>destroy the corresponding NFT</b>, permanently and without refund. By accepting these terms, the author consents to this.</p>
<h3>7. The NFT</h3>
<p>The NFT is a digital certificate recorded on the {chain} blockchain. It is neither an investment nor a financial product: no value or resale is guaranteed. It grants ownership of the token, not ownership of the whole mosaic.army artwork.</p>
<h3>8. A never-ending work</h3>
<p>mosaic.army is designed to last as long as possible, but the publisher cannot guarantee that the website will always be available. The NFT remains on the blockchain independently of the website, unless destroyed as provided in section 6.</p>
<h3>9. Complaints and mediation</h3>
<p>For any question or complaint: {email}. If a dispute cannot be resolved, the author may use the consumer mediator free of charge: {mediator}.</p>
<h3>10. Governing law</h3>
<p>These terms are governed by French law.</p>` },

    privacy: { title: "Privacy", html: `
<p>Data controller: {name}, {address} — {email}.</p>
<h3>What the website records</h3>
<ul>
<li><b>Your signature</b> (optional): shown publicly with your step, in the credits and on the NFT.</li>
<li><b>Your email</b>: used to contact you about your order and to send you the link to claim your NFT. It is never displayed or sold. If you ticked the box, it is also used to send you occasional news from mosaic.army: every email lets you unsubscribe, and you can withdraw your consent at any time by writing to {email}.</li>
<li><b>Your Solana wallet address</b> (optional): used only to send you your NFT. Like everything recorded on the blockchain, it becomes public as the owner of the NFT.</li>
<li><b>Your country</b>, derived from your IP address at payment: shown with your step and in the country ranking. Your IP address itself is never published.</li>
<li><b>Your IP address</b>: used briefly for security (square reservations, anti-abuse limits), then deleted.</li>
<li><b>Payment</b> is handled by Stripe: the website never sees your card.</li>
<li><b>Your browser</b> keeps your draft, your language and an anonymous identifier (local storage), so you can find your drawing again.</li>
</ul>
<h3>Services used</h3>
<p>OVH (hosting, France), Stripe (payment), Crossmint (NFTs, until they are created by the site itself), Cloudflare Turnstile (bot check), and Google Tag Manager for statistics, only if you accept cookies. Some of these services may process data outside the European Union, with the safeguards required by the GDPR.</p>
<h3>Retention</h3>
<p>Steps, signatures and countries stay with the artwork for as long as it exists. Emails and payment data are kept as long as needed to deliver or claim the NFT (three months; one year for purchases made before December 11, 2026) and for accounting obligations (10 years for accounting records).</p>
<h3>Your rights</h3>
<p>You can ask to access, correct or delete your data, or object to its processing, by writing to {email}. Removing your signature is always possible. The NFT, recorded on the blockchain, cannot be deleted. You can also contact the French data protection authority, the CNIL (www.cnil.fr).</p>` },
  };

  const MISSING = { fr: "[à compléter dans config.php]", en: "[to be completed in config.php]" };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  window.LEGAL = {
    pages: ["mentions", "cgv", "privacy"],
    // renvoie { title, html } avec les informations de l'éditeur insérées
    get(page, lang, info){
      const set = (lang === "en" ? EN : FR)[page]; if (!set) return null;
      const html = set.html.replace(/\{(\w+)\}/g, (_, k) => {
        const v = (info && info[k]) || (k === "chain" ? "Solana" : k === "mailNft" ? "nft@mosaic.army" : "");
        return v ? esc(v) : `<mark class="todo">${MISSING[lang === "en" ? "en" : "fr"]}</mark>`;
      });
      return { title: set.title, html };
    },
  };
})();
