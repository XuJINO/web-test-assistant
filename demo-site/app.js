const hotels = [
  { id: 1, city: '上海', name: '云栖·外滩酒店', location: '黄浦区中山东一路', price: 688 },
  { id: 2, city: '上海', name: '云栖·静安酒店', location: '静安区南京西路', price: 528 },
  { id: 3, city: '上海', name: '云栖·虹桥酒店', location: '长宁区虹桥路', price: 428 },
];
const form = document.querySelector('#search-form');
function render(city) {
  const matches = hotels.filter(hotel => hotel.city === city.trim());
  document.querySelector('#status').textContent = matches.length ? `${city}共${matches.length}家酒店可预订` : `${city}暂无符合条件的酒店`;
  const results = document.querySelector('#results');
  results.replaceChildren();
  if (!matches.length) {
    const empty = document.createElement('p'); empty.className = 'empty'; empty.textContent = '换个城市或日期再试试'; results.append(empty); return;
  }
  matches.forEach(hotel => {
    const card = document.createElement('article'); card.className = 'hotel-card';
    const details = document.createElement('div');
    const title = document.createElement('h3'); title.textContent = hotel.name;
    const location = document.createElement('p'); location.textContent = hotel.location;
    const link = document.createElement('a'); link.href = `booking.html?hotel=${hotel.id}`; link.textContent = '查看详情与预订';
    details.append(title, location, link);
    const price = document.createElement('span'); price.className = 'price'; price.textContent = `¥${hotel.price}`;
    card.append(details, price); results.append(card);
  });
}
form.addEventListener('submit', event => { event.preventDefault(); if (form.reportValidity()) render(document.querySelector('#city').value); });
render('上海');
