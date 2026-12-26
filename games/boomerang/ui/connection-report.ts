import type { Exchange } from './exchange.ts'

export function connectionReport(panel: HTMLElement, stats: string, exchange?: Exchange) {
  panel.textContent = stats
  const info = exchange?.read()
  if (!info || (!info.title && !info.note)) return
  const section = document.createElement('section')
  section.className = 'exchange'
  function field(tag: string, text: string) {
    const item = document.createElement(tag)
    item.textContent = text
    return item
  }
  if (info.title) section.append(field('h3',info.title))
  if (info.note) section.append(field('small',info.note))
  if (info.guard) section.append(field('small',info.guard))
  if (info.rows.length) {
    const list = document.createElement('ol')
    for (const { time,source,name,text } of info.rows) {
      const row = document.createElement('li')
      row.className = source
      row.append(field('span',time),' ',field('b',name),' ',field('span',text+'\n'))
      list.append(row)
    }
    section.append(list,field('div',info.footer))
  }
  panel.prepend(section)
}
