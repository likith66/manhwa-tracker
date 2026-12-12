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
