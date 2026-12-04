const send = (msg) => chrome.runtime.sendMessage(msg);
const $ = (id) => document.getElementById(id);

function render(s) {
  $('aiConsent').checked = !!s.aiConsent?.granted;
  $('consentInfo').textContent = s.aiConsent?.granted ? `Permission given on ${new Date(s.aiConsent.at).toLocaleString()}.` : 'No permission given: explanations are created on your device only.';
  $('shareSiteType').checked = !!s.shareSiteType;
  $('shareSiteType').disabled = !s.aiConsent?.granted;
  $('validationMode').checked = !!s.validationMode;
}
const saved = (s) => { render(s); $('status').textContent = 'Saved.'; setTimeout(() => { $('status').textContent = ''; }, 1500); };

$('aiConsent').addEventListener('change', async (e) => {
  let s = await send({ type: 'setConsent', granted: e.target.checked });
  if (!e.target.checked) s = await send({ type: 'updateSettings', patch: { shareSiteType: false } });
  saved(s);
});
$('shareSiteType').addEventListener('change', async (e) => saved(await send({ type: 'updateSettings', patch: { shareSiteType: e.target.checked } })));
$('validationMode').addEventListener('change', async (e) => saved(await send({ type: 'updateSettings', patch: { validationMode: e.target.checked } })));
send({ type: 'getSettings' }).then(render);
