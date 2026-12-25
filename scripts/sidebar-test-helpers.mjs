// Project and tag trees share the same pane; reveal the requested library first.
export async function revealLibrary(page,mode){
 const button=page.locator(`[data-library="${mode}"]`);
 if(await button.getAttribute('aria-pressed')!=='true')await button.click();
}
export async function revealView(page,view){
 if(view.startsWith('tag:'))await revealLibrary(page,'tags');
 else if(view.startsWith('project:')||view.startsWith('folder:'))await revealLibrary(page,'projects');
}
export async function revealTarget(page,target){
 await target.waitFor({state:'attached'});
 const view=await target.getAttribute('data-view');
 if(view)await revealView(page,view);
}
