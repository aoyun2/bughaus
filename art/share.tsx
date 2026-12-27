import { render } from 'preact'
import { faceOf } from '../src/shared/protocol'
import { fetchCrayon } from '../src/client/art/crayon'
import { Portrait } from '../src/client/ui/Critter'
import { Brilliant } from '../src/client/ui/parts'

await fetchCrayon()
render(<main>
  <h1>Bug<em>haus<Brilliant /></em></h1>
  <p>Play bughouse chess online</p>
  <div>{[faceOf(4, 4, 0, 0, 5, 0), faceOf(3, 5, 10, 1, 2, 1), faceOf(5, 1, 0, 0, 1, 0), faceOf(0, 3, 1, 0, 0, 0), faceOf(1, 9, 3, 2, 7, 2)].map(number => <Portrait key={number} face={number} />)}</div>
</main>, document.body)
