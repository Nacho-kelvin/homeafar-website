const host = "www.homeafar.org";
const key = "1546e35541a34403b8dd38cdd84ddf4c";
const routes = [
  "/",
  "/about",
  "/safe-landing",
  "/tourism-to-africa",
  "/protection-and-justice",
  "/womens-health",
  "/events",
  "/stories-from-afar",
  "/beyond-the-borders",
  "/beyond-the-borders/kenya",
  "/opportunities",
  "/get-involved",
  "/contact",
  "/privacy",
];

const response = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    host,
    key,
    keyLocation: `https://${host}/api/indexnow.txt`,
    urlList: routes.map((route) => `https://${host}${route}`),
  }),
});

if (!response.ok) {
  throw new Error(`IndexNow submission failed: ${response.status} ${await response.text()}`);
}

console.log(`IndexNow accepted ${routes.length} public URLs.`);
