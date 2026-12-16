// Regenerate proposed public types using the live Supabase generator's
// relationships and helpers. Proposals only add columns to existing public tables.
// Private backend row types use decimal strings for bigint/numeric SQL drivers.
const fs = require('node:fs')
module.exports = async pg => {
  const cols = (await pg.query(`select table_schema,table_name,column_name,data_type,is_nullable,column_default
    from information_schema.columns where table_schema in ('public','cloud_private')
    order by table_schema,table_name,column_name`)).rows
  function fields(rows, mode, backend) {
    return rows.map(c=>{
      const nullable=c.is_nullable==='YES'
      const optional=mode==='Update'||(mode==='Insert'&&(nullable||c.column_default!==null))
      const type=({'boolean':'boolean','integer':'number','smallint':'number','ARRAY':'number[]',
        'bigint':backend?'string':'number','numeric':backend?'string':'number',
        'timestamp with time zone':'string','text':'string','uuid':'string'})[c.data_type]
      if (!type) throw Error(c.data_type)
      return c.column_name+(optional?'?':'')+': '+type+(nullable?' | null':'')
    })
  }
  let source=fs.readFileSync('supabase/types/live.ts','utf8').replaceAll('\r\n','\n')
  const privateTables=[]
  for(const name of new Set(cols.map(c=>c.table_name))){
    const rows=cols.filter(c=>c.table_name===name)
    if(rows[0].table_schema==='cloud_private'){
      privateTables.push('  '+name+': {\n    '+fields(rows,'Row',true).join('\n    ')+'\n  }')
      continue
    }
    for(const mode of ['Row','Insert','Update']){
      const start=source.indexOf('      '+name+': {')
      const marker='        '+mode+': {\n'
      const pos=source.indexOf(marker,start)
      const end=source.indexOf('\n        }',pos)
      if(start<0||pos<0||end<0)throw Error('Missing '+name+'.'+mode)
      source=source.slice(0,pos+marker.length)+'          '+fields(rows,mode,false).join('\n          ')+source.slice(end)
    }
  }
  fs.writeFileSync('supabase/types/proposed.ts','// Generated offline for migration tests. Use live.ts for deployed public types.\n'+source.trimEnd()+
    '\n\n// SQL adapter rows, never exposed through PostgREST. Treat view fields as nullable.\nexport type PrivateRows = {\n'+privateTables.join('\n')+'\n}\n')
}
