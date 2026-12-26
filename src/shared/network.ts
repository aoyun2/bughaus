/** Who is asking. A home with IPv6 has a whole block of addresses, which the first four groups identify. */
export const networkOf = (request: Request) => {
  const address = request.headers.get('cf-connecting-ip') ?? ''
  return address.includes(':') ? address.split(':').slice(0, 4).join(':') : address
}
