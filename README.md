# Rekonstrukcija kuće

Web aplikacija za vođenje rekonstrukcije: faze radova, referentni troškovnik, ponude izvođača i trgovina s automatskom usporedbom, nabava materijala s rokovima narudžbe i evidencija troškova.

Radi kao statična stranica na **GitHub Pages**, na računalu i mobitelu, i može se instalirati kao aplikacija. Kod je u javnom repozitoriju, a **podaci i datoteke ponuda u zasebnom privatnom repozitoriju** (isti model kao „Moje financije”).

## Mogućnosti

- **Referentni troškovnik**: uvoz Excel troškovnika s cijenama. Njegove jedinične cijene su mjerilo za sve ponude.
- **Ponude izvođača u dvije varijante**: *rad + materijal izvođača* i *samo rad (moj materijal)*. Za varijantu „samo rad” aplikacija dodaje cijenu vašeg materijala (najbolja ponuda trgovine ili vaša procjena), pa se obje varijante uspoređuju pošteno.
- **Uvoz ponuda**: povucite ili odaberite datoteku (na mobitelu i „Podijeli” iz e-pošte na Androidu).
  - Excel: vraćeni tenderski troškovnik čita se točno, po retku.
  - PDF i Word s ispunjenim troškovnikom: cijene se traže po jedinici mjere i količini svake stavke.
  - Skenirane ponude, fotografije i slobodni formati: opcionalno preko Claude API-ja (vaš ključ), ili ručni unos uz prikazan tekst datoteke.
  - Ako jedan dokument ima obje varijante, Claude ih sprema kao dvije ponude.
- **Usporedba**: za svaku skupinu radova najpovoljnija potpuna ponuda, razlika prema referenci i prema sljedećoj ponudi, obuhvat stavki, najniža cijena po stavci. Svi iznosi su s PDV-om (ponude bez PDV-a, s PDV-om i obrtnici izvan sustava PDV-a uspoređuju se na istoj osnovi). Kad isti izvođač pošalje obje varijante, aplikacija pokaže koliko on računa materijal u odnosu na vašu kupnju.
- **Trgovine**: izvoz upita (Excel s popisom materijala i šiframa), uvoz ispunjenog upita, usporedba po materijalu, „najjeftinija kombinacija” i „sve u jednoj trgovini” s dostavom.
- **Materijal**: datum narudžbe = početak faze − rok isporuke; pomakom faze pomiču se i narudžbe.
- **Faze** s vremenskom crtom, **troškovi** (plaćeno / ugovoreno), **kontakti**, prihvaćanje ponude s upisom u troškove.

## Postavljanje (jednokratno)

1. **Javni repozitorij za aplikaciju**, npr. `rekonstrukcija`: učitajte sve datoteke iz ove mape (i `.nojekyll`).
   Settings → Pages → Source: *Deploy from a branch* → `main` / `(root)`. Aplikacija je za minutu-dvije na `https://<korisnik>.github.io/rekonstrukcija/`.
2. **Privatni repozitorij za podatke**, npr. `rekonstrukcija-podaci` (Private, može biti prazan, samo s README).
3. **Token**: GitHub → Settings → Developer settings → Personal access tokens → *Fine-grained tokens* → Generate.
   Repository access: *Only select repositories* → `rekonstrukcija-podaci`. Permissions → Repository → **Contents: Read and write**.
4. Otvorite aplikaciju na računalu → **Odaberi datoteku** → `rekonstrukcija-pocetni-podaci.json` (troškovnik, faze, materijal).
5. **Postavke → Sinkronizacija**: korisnik, `rekonstrukcija-podaci`, token → *Spremi i poveži*. Na mobitelu otvorite istu adresu i upišite iste postavke – podaci se preuzmu sami.
6. Instalacija: Chrome/Edge na računalu (ikona za instalaciju u adresnoj traci), Android (Dodaj na početni zaslon), iPhone (Safari → Dijeli → Dodaj na početni zaslon).

Token i Claude ključ spremaju se samo u pregledniku na tom uređaju. Nikad ih ne stavljajte u javni repozitorij.

## Claude API (opcionalno)

Za skenirane i fotografirane ponude, ponude trgovina u slobodnom obliku i ponude koje nisu ispunjeni troškovnik.
Ključ s https://console.anthropic.com → **Postavke → Claude** → *Spremi i provjeri*. Zadani model je Claude Sonnet 5.5; jeftiniji je Claude Haiku 5.5. Preporuka: u konzoli postavite mjesečni limit potrošnje.

## Kako se računa „najpovoljnije”

- Jedinična cijena iz ponude × količina iz referentnog troškovnika, preračunato na iznos s PDV-om, umanjeno za popust.
- Varijanta „samo rad”: + vaš materijal za tu stavku (materijal povezan sa stavkom u odjeljku Materijal). Ako za stavku koja traži materijal nema cijene, ponuda se ne proglašava potpunom.
  Za stavke bez materijala (rušenje, demontaža, skela, montaža) ništa se ne dodaje; to se za svaku stavku može promijeniti u troškovniku.
- Najpovoljnija je najjeftinija **potpuna** ponuda za skupinu radova. Nepotpune se prikazuju i s dopunom referentnim cijenama.

## Struktura

```
index.html            sučelje
styles.css            izgled
sw.js                 rad bez interneta, instalacija, primanje podijeljenih datoteka
js/app.js             navigacija, pregled, faze, troškovi, kontakti, postavke
js/offers.js          troškovnik, ponude, uređivanje ponude, usporedba, materijal
js/compare.js         izračun usporedbe
js/import.js          čitanje Excel/PDF/Word datoteka, prepoznavanje cijena, Claude API
js/state.js           stanje i sinkronizacija
js/store.js           lokalna pohrana, GitHub, datoteke ponuda (IndexedDB)
js/version.js         verzija i obavijest o novoj verziji
vendor/               SheetJS, mammoth, pdf.js i fontovi (lokalno, bez CDN-a)
```

## Objava nove verzije

1. U `js/version.js` povećati `APP_VERSION` i `APP_DATE`.
2. Isti broj, datum i kratak opis upisati u `version.json`.
3. Učitati cijelu mapu na GitHub. Aplikacija pri sljedećem pokretanju ponudi novu verziju.
