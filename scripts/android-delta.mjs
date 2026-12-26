import {createHash} from 'node:crypto'
import {Buffer} from 'node:buffer'

// Content-defined boundaries recover alignment after a ZIP entry changes size.
// Each instruction is a signed big-endian length. Positive copies from an
// absolute base offset, negative embeds literal bytes.
function* chunks(data) {
  let start=0, hash=0
  for(let i=0;i<data.length;i++){
    hash=((hash<<1)+Math.imul(data[i]+1,0x9e3779b1))|0
    const length=i+1-start
    if(i+1===data.length || length>=65536 || (length>=4096 && (hash&8191)===0)){
      const bytes=data.subarray(start,i+1)
      yield {start,bytes,key:createHash('sha256').update(bytes).digest('hex')}
      start=i+1
      hash=0
    }
  }
}
export function delta(base,target){
  const offsets=new Map()
  for(const chunk of chunks(base)) offsets.set(chunk.key,chunk.start)
  const output=[Buffer.from('PCD1')]
  for(const {bytes,key} of chunks(target)){
    const pos=offsets.get(key)
    const header=Buffer.alloc(pos===undefined?4:8)
    header.writeInt32BE(pos===undefined?-bytes.length:bytes.length)
    if(pos!==undefined) header.writeInt32BE(pos,4)
    output.push(header)
    if(pos===undefined) output.push(bytes)
  }
  return Buffer.concat(output)
}
