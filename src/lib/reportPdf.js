function pdfText(text) {
  return text.normalize('NFKD').replace(/[‘’]/g,"'").replace(/[–—]/g,'-').replace(/·/g,' / ')
    .replace(/[^\x20-\x7e]/g,'').replace(/[\\()]/g,'\\$&')
}

export function downloadReport(title, report) {
  const lines = (title+'\n\n'+report).split('\n').flatMap(line=>line.match(/.{1,88}(?:\s|$)|\S{1,88}/g) ?? [''])
  const pages = []
  for (let i=0;i<lines.length;i+=49) pages.push(lines.slice(i,i+49))
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(4+i*2)+' 0 R').join(' ')+'] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const [i,page] of pages.entries()) {
    const stream = 'BT /F1 11 Tf 14 TL 44 790 Td\n'+page.map(line=>'('+pdfText(line.trim())+') Tj T*').join('\n')+'\nET'
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(5+i*2)+' 0 R >>')
    objects.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream')
  }
  let data = '%PDF-1.4\n'
  const offsets = objects.map((object,i)=>{const offset=data.length;data+=(i+1)+' 0 obj\n'+object+'\nendobj\n';return offset})
  const start = data.length
  data += 'xref\n0 '+(offsets.length+1)+'\n0000000000 65535 f \n'+offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')
  data += 'trailer\n<< /Size '+(offsets.length+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF'
  const url = URL.createObjectURL(new Blob([data],{ type:'application/pdf' }))
  const link = document.createElement('a')
  link.href = url
  link.download = title.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.pdf'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
