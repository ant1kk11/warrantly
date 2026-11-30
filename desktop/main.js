// Настольная оболочка Warrantly: окно приложения, трей и автозапуск для напоминаний
const {app,BrowserWindow,Tray,Menu,nativeImage,shell}=require('electron');
const path=require('path');
let autoUpdater=null;try{({autoUpdater}=require('electron-updater'))}catch{}
let win,tray,quitting=false;

if(!app.requestSingleInstanceLock())app.quit();
app.setAppUserModelId('app.warrantly.desktop');

function createWindow(){
  win=new BrowserWindow({
    width:1240,height:820,minWidth:380,minHeight:560,
    title:'Warrantly',backgroundColor:'#E9EBE4',show:false,
    icon:path.join(__dirname,'app/icons/icon-512.png'),
    autoHideMenuBar:true,
    webPreferences:{contextIsolation:true,sandbox:true}
  });
  win.loadFile(path.join(__dirname,'app/index.html'));
  win.once('ready-to-show',()=>win.show());
  // внешние ссылки — в системный браузер
  win.webContents.setWindowOpenHandler(({url})=>{shell.openExternal(url);return {action:'deny'}});
  // закрытие окна прячет его в трей — напоминания продолжают работать
  win.on('close',e=>{if(!quitting){e.preventDefault();win.hide()}});
}

app.whenReady().then(()=>{
  createWindow();
  // автообновление: новая версия скачивается с GitHub Releases и ставится при следующем запуске
  if(autoUpdater&&app.isPackaged){autoUpdater.autoDownload=true;autoUpdater.checkForUpdatesAndNotify().catch(()=>{});setInterval(()=>autoUpdater.checkForUpdatesAndNotify().catch(()=>{}),6*3600e3)}
  const icon=nativeImage.createFromPath(path.join(__dirname,'app/icons/icon-192.png')).resize({width:18,height:18});
  tray=new Tray(icon);
  tray.setToolTip('Warrantly');
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Открыть Warrantly',click:()=>{win.show();win.focus()}},
    {label:'Запускать вместе с системой',type:'checkbox',checked:app.getLoginItemSettings().openAtLogin,
      click:i=>app.setLoginItemSettings({openAtLogin:i.checked,openAsHidden:true})},
    {type:'separator'},
    {label:'Выйти',click:()=>{quitting=true;app.quit()}}
  ]));
  tray.on('click',()=>{win.isVisible()?win.focus():win.show()});
});
app.on('second-instance',()=>{if(win){win.show();win.focus()}});
app.on('activate',()=>{if(win)win.show()});
app.on('before-quit',()=>{quitting=true});
