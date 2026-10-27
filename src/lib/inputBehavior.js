export function sanitizeNumberInput(value, allowDecimal = false) {
  const digitsAndDecimal = String(value).replace(/[^\d.]/g, '')
  if (!allowDecimal) return digitsAndDecimal.replace(/\./g, '')

  const decimalPoint = digitsAndDecimal.indexOf('.')
  if (decimalPoint < 0) return digitsAndDecimal
  return `${digitsAndDecimal.slice(0, decimalPoint + 1)}${digitsAndDecimal.slice(decimalPoint + 1).replace(/\./g, '')}`
}

export function guardSelectWheel(event, scrollPage) {
  const select = event.target?.closest?.('select')
  if (!select) return false
  event.preventDefault()
  scrollPage(select, event.deltaX, event.deltaY)
  return true
}
