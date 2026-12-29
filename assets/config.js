// =====================================================================
//  Configuration du site
// =====================================================================
//  1. Crée un projet sur https://supabase.com (gratuit)
//  2. Exécute supabase/schema.sql dans le SQL Editor
//  3. Copie ici "Project URL" et la clé "anon / publishable"
//     (Project Settings > API). Cette clé est faite pour être publique.
//
//  Tant que ces deux valeurs sont vides, le site fonctionne en
//  "mode démo" : les données restent dans le navigateur (localStorage).
// =====================================================================
window.HSC_CONFIG = {
  supabaseUrl: "https://zjkzwpzcehocynbxlmcz.supabase.co",
  supabaseAnonKey: "sb_publishable_mFBBtxwmiAgYTpkvperW2w_IZnxulpn",

  event: {
    name: "HomeStory Cup 30",
    dates: "du jeudi 8 au dimanche 11 avril 2027",
    venue: "SnowWorld Neuss",
    address: "An der Skihalle 1, 41472 Neuss, Allemagne",
    website: "https://homestorycup.com/",
  },

  // Hôtels proposés par TaKeTV (~15 min du lieu, navettes prévues)
  hotels: [
    "TRIP INN Hotel Düsseldorf-Neuss",
    "ibis Styles Neuss",
    "Best Western Comfort Business Hotel",
    "Dorint Kongresshotel Düsseldorf Neuss",
  ],

  // Dates acceptées pour les trajets aller / retour
  tripDates: { min: "2027-04-05", max: "2027-04-14" },

  // Jours de présence possibles (id = date ISO)
  days: [
    { id: "2027-04-08", label: "Jeu. 8 avril", hint: "groupes A & B" },
    { id: "2027-04-09", label: "Ven. 9 avril", hint: "groupes C & D + soirée" },
    { id: "2027-04-10", label: "Sam. 10 avril", hint: "playoffs" },
    { id: "2027-04-11", label: "Dim. 11 avril", hint: "finale + soirée" },
  ],

  // Nuits sur place (id = date du soir)
  nights: [
    { id: "2027-04-07", label: "Mer. 7 → Jeu. 8" },
    { id: "2027-04-08", label: "Jeu. 8 → Ven. 9" },
    { id: "2027-04-09", label: "Ven. 9 → Sam. 10" },
    { id: "2027-04-10", label: "Sam. 10 → Dim. 11" },
    { id: "2027-04-11", label: "Dim. 11 → Lun. 12" },
  ],
};
