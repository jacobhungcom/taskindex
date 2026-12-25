// A locator's box after the page settles: render() redraws whole regions, so a single boundingBox() can land on an
// element that was just replaced and come back null. Retries up to ~2 seconds,
// then returns null like boundingBox() so the caller's assert still names what is missing.
export async function settledBox(locator,{tries=20,wait=100}={}){
 for(let i=0;i<tries;i++){const box=await locator.boundingBox().catch(()=>null);if(box)return box;await locator.page().waitForTimeout(wait);}
 return null;
}

// Resize, then wait until the web app has re-rendered for the new layout (body[data-layout], set in src/web/main.ts).
// Crossing the 1024px breakpoint re-renders everything; an element found before that is about to be replaced.
export async function setViewport(page,size){
  await page.setViewportSize(size);
  const want=size.width<=1023?'compact':'wide';
  await page.waitForFunction(w=>!document.body?.dataset.layout||document.body.dataset.layout===w,want);
}
