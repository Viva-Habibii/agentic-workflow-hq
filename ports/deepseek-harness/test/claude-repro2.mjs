// DeepSeek-only projection of Claude's repro2.mjs, plus cut-off checks.
import {mask} from '../src/board.js'
for (const label of ['', 'RSA ', 'EC ', 'OPENSSH ']) {
  const type=label+'PRIVATE KEY'
  const part='-----BEGIN '+type+'-----\nFAKEBODY123'
  const full=part+'\n-----END '+type+'-----'
  const complete=mask(full).includes('FAKEBODY'), cut=mask(part).includes('FAKEBODY')
  console.log('header "'+type+'" leaks -> deepseek complete:',complete,'cut off:',cut)
  if(complete||cut)process.exitCode=1
}
