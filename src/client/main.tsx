import '@fontsource-variable/archivo/wdth.css'
import '@fontsource/tiktok-sans/latin-600.css'
import './styles/base.css'
import './styles/ink.css'
import './styles/stage.css'
import './styles/home.css'
import './styles/room.css'
import './styles/sheets.css'
import './styles/emotes.css'
import { render } from 'preact'
import { installSound } from './audio/sound'
import { App } from './ui/App'
import { installPresses } from './ui/press'

installSound()
installPresses()
render(<App />, document.getElementById('root')!)
