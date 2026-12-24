# account: what needs a browser

## account-theme: Theme, contrast, links in the desktop app
where: https://app.notion.com/?target=user_settings, the rows Theme, High contrast and Open links in desktop app
why: the browser keeps these in its own storage; no request goes to Notion, so nothing outside that browser can change them
steps:
1. Open https://app.notion.com/?target=user_settings in the browser whose look is to change
2. In the row Theme open the list and choose Use system setting, Light or Dark
3. In the row High contrast open the list and choose Use system setting, Standard contrast or High contrast
4. Turn the switch Open links in desktop app on or off
inputs: the theme, the contrast, or on/off for the links
verify: the page changes its look at once; the row shows the chosen value
axi_help: `notion-axi account theme --look dark` prints these steps with the values filled in
