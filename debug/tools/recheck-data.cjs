const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
process.chdir(path.resolve(__dirname,'../..'));
const es=require(path.resolve('node_modules/esbuild'));
function make(){
const code=es.buildSync({stdin:{contents:['app/storage','app/projectRepository','app/storageLayout','editor/lib/documentCollect','editor/lib/chartExport','editor/lib/saveEditedSet','editor/osuEdit'].map(p=>"export * from './"+p+"'").join('\n'),resolveDir:process.cwd()},write:false,platform:'node',format:'cjs',bundle:true,logLevel:'silent'}).outputFiles[0].text;
let m={exports:{}};new Function('module','exports','require',code)(m,m.exports,require);return m.exports
}
(async()=>{
const c=make();
const src=['osu file format v14','[General]','Mode: 3','AudioFilename: a.mp3','[Metadata]','Version:Original','Title:Test','Artist:T','Creator:M','[Difficulty]','CircleSize:4','[Events]','[TimingPoints]','0,500,4,1,0,100,1,0','[HitObjects]','64,192,1500,1,0,0:0:0:0:'].join('\n');
const diff={file:'A',name:'Original',audio:'a.mp3',keys:4,bpm:120};
const suite={folder:'test',diffs:[diff]},key=c.editorDocTag('test','A',null);
const slots={stores:new Map(),mapPatches:{},previewEdits:{},timingEdits:{}};
for(const raw of [src,src.replace('[Events]','[Events]\n0,0,"old.png",0,0')]){
const out=await c.collectEditedTexts({suite,slots,currentFile:'B',loadChart:async()=>raw,assetNames:{background:'new.jpg'}});
console.log('had bg',raw.includes('old.png'),'has new bg',out.A.includes('new.jpg'))}
slots.previewEdits[key]=123;
const edited=await c.collectEditedTexts({suite,slots,currentFile:'B',loadChart:async()=>src});
console.log('sibling',edited.A.match(/PreviewTime:.*/)?.[0]);
const text=c.createRateOsuText(src,[{column:0,startTime:1500}],4,1.5,'1.5x');
const created={file:'R',id:'R',rate:1.5,diff:{...diff,file:'R'},text};
const r=await c.saveEditedSet({suite:c.suiteWithCreatedDiffs(suite,[created]),currentDiff:created.diff,text,meta:{},keys:4,diffName:'1.5x',audio:'a.mp3'}, {storeLocalChart:async()=>{},loadChart:async()=>src});
console.log('saved Rate',r.set.diffs[0],text.split('[HitObjects]')[1].trim());
let zip;global.document={createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}};global.window={setTimeout(){}};
URL.createObjectURL=b=>{zip=b;return 'blob:mock'};
const missing=await c.exportChartText('osz',src.replace('a.mp3','audio/a.mp3').replace('[Events]','[Events]\n0,0,"images/bg.jpg",0,0'),'Song','Hard',{audioUrl:'data:audio/mpeg;base64,QUFB',bgUrl:'data:image/jpeg;base64,QkJC'});
const zfile=await require(path.resolve('node_modules/jszip')).loadAsync(await zip.arrayBuffer());console.log('zip missing',missing,'entries',Object.keys(zfile.files),'ref',(await zfile.file('Hard.osu').async('string')).match(/AudioFilename:.*/)[0]);
delete global.window;delete global.document;
const files=c.serializeStorageFiles({[c.STORAGE_KEYS.localCharts]:'{"A":"ok"}'});files['library/charts.json']='{bad';let saved;
global.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{if(cmd.endsWith('_load'))return {files};saved=args.files}};
await c.initDesktopStorage();c.writeJSON(c.STORAGE_KEYS.favs,['f']);await c.flushStorage();console.log('desktop files',Object.keys(files).length,'charts after',saved?.['library/charts.json']);
delete global.__TAURI_INTERNALS__;
let db=new Map();global.localStorage={get length(){return db.size},key:i=>[...db.keys()][i],getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)};
const w=make();await w.initDesktopStorage();w.writeStorage(w.STORAGE_KEYS.placementTool,'note');console.log('placement backed up',w.collectBackupEntries().some(e=>e.key===w.STORAGE_KEYS.placementTool));
const old=localStorage.setItem;localStorage.setItem=(k,v)=>{if(k.endsWith('library/projects.json'))throw Error('simulated quota');old(k,v)};
console.log('project commit',await w.commitLocalProjects([suite],[{folder:'test',file:'A',text:src}]));
const z=make();await z.initDesktopStorage();console.log('after reload projects',z.loadLocalProjects().length,'unindexed body',!!z.readLocalChartText('test','A'));
assert.equal(r.set.diffs[0].rate,1.5);
assert.ok(zfile.file('audio/a.mp3') && zfile.file('images/bg.jpg'));
assert.equal(saved,undefined);
assert.equal(z.readLocalChartText('test','A'),null);
assert.ok(z.collectBackupEntries().some(e=>e.key===z.STORAGE_KEYS.placementTool));
})().catch(e=>{console.error(e);process.exitCode=1})
