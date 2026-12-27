import '@fontsource-variable/archivo/wdth.css'
import '@fontsource/tiktok-sans/latin-600.css'
import './styles/base.css'
import './styles/ink.css'
import './styles/stage.css'
import './styles/home.css'
import './styles/room.css'
import './styles/sheets.css'
import './styles/player.css'
import './styles/emotes.css'
import { render } from 'preact'
import { fetchArt } from './art/ready'
import { installSound } from './audio/sound'
import { route } from './route'
import { App } from './ui/App'
import { prepareHome } from './ui/Home'
import { installPresses } from './ui/press'
import { trackVisibleHeight } from './visible'

installSound()
installPresses()
trackVisibleHeight()
const start = () => render(<App />, document.getElementById('root')!), art = fetchArt()
// The document already has the home page's title in it, which stays until the rest can join it. A room connects in the meantime.
if (route.value.page === 'home') void art.then(prepareHome).then(start, start)
else start()
