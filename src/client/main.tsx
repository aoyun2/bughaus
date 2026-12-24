import '@fontsource-variable/archivo/wdth.css'
import '@fontsource/tiktok-sans/latin-800.css'
import './styles/base.css'
import './styles/stage.css'
import './styles/home.css'
import './styles/room.css'
import './styles/sheets.css'
import './styles/emotes.css'
import { render } from 'preact'
import { installSound } from './audio/sound'
import { App } from './ui/App'
import { installPressSounds } from './ui/press'

installSound()
installPressSounds()
render(<App />, document.getElementById('root')!)
