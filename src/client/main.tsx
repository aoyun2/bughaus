import '@fontsource-variable/bricolage-grotesque/wght.css'
import '@fontsource-variable/hanken-grotesk/wght.css'
import './styles/base.css'
import './styles/stage.css'
import './styles/panels.css'
import { render } from 'preact'
import { installSound } from './audio/sound'
import { App } from './ui/App'
import { installPressSounds } from './ui/press'

installSound()
installPressSounds()
render(<App />, document.getElementById('root')!)
