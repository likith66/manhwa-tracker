// Sample list shown until you enter your passphrase.
function daysAgo(n) { return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10); }
window.MANHWA_DEMO = [
 {
  "id": "omniscient-reader",
  "title": "Omniscient Reader",
  "read": 300,
  "info": {
   "muId": "50369844984",
   "latest": 319,
   "date": daysAgo(3),
   "completed": false,
   "onHiatus": false,
   "cover": "demo/omniscient-reader.jpg"
  }
 },
 {
  "id": "nano-machine",
  "title": "Nano Machine",
  "read": 338,
  "info": {
   "muId": "114563652",
   "latest": 342,
   "date": daysAgo(3),
   "completed": false,
   "onHiatus": false,
   "cover": "demo/nano-machine.jpg"
  }
 },
 {
  "id": "the-beginning-after-the-end",
  "title": "The Beginning After the End",
  "read": 250,
  "info": {
   "muId": "60735012287",
   "latest": 250,
   "date": null,
   "completed": false,
   "onHiatus": false,
   "cover": "demo/the-beginning-after-the-end.jpg"
  }
 },
 {
  "id": "second-life-ranker",
  "title": "Second Life Ranker",
  "read": 225,
  "info": {
   "muId": "34373027975",
   "latest": 239,
   "date": daysAgo(2),
   "completed": false,
   "onHiatus": false,
   "cover": "demo/second-life-ranker.jpg"
  }
 },
 {
  "id": "the-world-after-the-fall",
  "title": "The World After the Fall",
  "read": 240,
  "info": {
   "muId": "39426575272",
   "latest": 262,
   "date": daysAgo(3),
   "completed": false,
   "onHiatus": false,
   "cover": "demo/the-world-after-the-fall.jpg"
  }
 },
 {
  "id": "nebulas-civilization",
  "title": "Nebula's Civilization",
  "read": 120,
  "info": {
   "muId": "32000029889",
   "latest": 140,
   "date": daysAgo(137),
   "completed": false,
   "onHiatus": true,
   "cover": "demo/nebulas-civilization.jpg"
  }
 }
];

window.MANHWA_WISH_DEMO = [
 {
  "id": "demo-wish-1",
  "title": "Return of the Mount Hua Sect",
  "checkedAt": "2026-01-01T00:00:00+00:00",
  "info": {
   "muId": "1", "cover": "demo/mount-hua.jpg", "type": "Manhwa", "year": "2021", "rating": 8.4, "votes": 4210, "latest": 140, "completed": false, "onHiatus": false,
   "status": "140 Chapters (Ongoing)", "authors": ["Biga", "LICO"],
   "genres": ["Action", "Adventure", "Martial arts", "Drama"], "tags": ["Regression", "Sect", "Strong lead"],
   "description": "Once the greatest swordsman of the Mount Hua Sect, he is sent back a hundred years after his death into the body of a young beggar. The sect he loved has fallen far, and he sets out to restore its name."
  }
 },
 {
  "id": "demo-wish-2",
  "title": "Lookism",
  "checkedAt": "2026-01-01T00:00:00+00:00",
  "info": {
   "muId": "2", "cover": "demo/lookism.jpg", "type": "Manhwa", "year": "2014", "rating": 7.9, "votes": 9800, "latest": 500, "completed": false, "onHiatus": false,
   "status": "500 Chapters (Ongoing)", "authors": ["Park Tae-joon"],
   "genres": ["Drama", "School life", "Slice of life"], "tags": ["Bullying", "Body swap"],
   "description": "Bullied for his looks, a high-schooler wakes up one day in a second, handsome body, and learns how differently the world treats him."
  }
 }
];
