const { getStore } = require("@netlify/blobs");

exports.handler = async (event, context) => {
  const path = event.path;
  const method = event.httpMethod;
  const store = getStore('remote_control');
  
  // CORS headers
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  };

  // Handle preflight
  if (method === 'OPTIONS') {
    return { statusCode: 200, headers };
  }

  try {
    // API: Регистрация цели
    if (path.endsWith('/api/register') && method === 'POST') {
      const data = JSON.parse(event.body);
      const targetId = data.target_id;
      
      // Сохраняем информацию о цели
      await store.set(`target_${targetId}`, JSON.stringify({
        ...data,
        last_seen: Date.now(),
        online: true,
        created_at: Date.now()
      }));
      
      // Добавляем в список активных целей
      const activeList = await store.get('active_targets') || '[]';
      let targets = JSON.parse(activeList);
      
      if (!targets.includes(targetId)) {
        targets.push(targetId);
        await store.set('active_targets', JSON.stringify(targets));
      }
      
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true, target_id: targetId })
      };
    }

    // API: Получение списка целей
    if (path.endsWith('/api/targets') && method === 'GET') {
      const activeList = await store.get('active_targets') || '[]';
      const targetIds = JSON.parse(activeList);
      const now = Date.now();
      
      const targets = [];
      for (const targetId of targetIds) {
        const targetData = await store.get(`target_${targetId}`);
        if (targetData) {
          const target = JSON.parse(targetData);
          // Проверяем онлайн статус (последние 60 секунд)
          target.online = (now - target.last_seen) < 60000;
          target.id = targetId;
          targets.push(target);
        }
      }
      
      // Сортируем по времени последней активности
      targets.sort((a, b) => b.last_seen - a.last_seen);
      
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify(targets)
      };
    }

    // API: Heartbeat
    if (path.includes('/api/heartbeat/') && method === 'POST') {
      const targetId = path.split('/').pop();
      const targetData = await store.get(`target_${targetId}`);
      
      if (targetData) {
        const target = JSON.parse(targetData);
        target.last_seen = Date.now();
        target.online = true;
        await store.set(`target_${targetId}`, JSON.stringify(target));
      }
      
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true })
      };
    }

    // API: Загрузка скриншота
    if (path.includes('/api/screen/') && method === 'POST') {
      const targetId = path.split('/').pop();
      const data = JSON.parse(event.body);
      
      await store.set(`screen_${targetId}`, JSON.stringify({
        screen: data.screen,
        timestamp: Date.now(),
        quality: data.quality || 70
      }));
      
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true })
      };
    }

    // API: Получение скриншота
    if (path.includes('/api/screen/') && method === 'GET') {
      const targetId = path.split('/').pop();
      const screenData = await store.get(`screen_${targetId}`);
      
      if (!screenData) {
        return {
          statusCode: 404,
          headers,
          body: JSON.stringify({ error: 'No screen data' })
        };
      }
      
      const data = JSON.parse(screenData);
      const now = Date.now();
      
      // Если данные старше 15 секунд - удаляем
      if (now - data.timestamp > 15000) {
        await store.set(`screen_${targetId}`, null);
        return {
          statusCode: 404,
          headers,
          body: JSON.stringify({ error: 'Screen data expired' })
        };
      }
      
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify(data)
      };
    }

    // API: Отправка команды
    if (path.endsWith('/api/send-command') && method === 'POST') {
      const data = JSON.parse(event.body);
      const { target_id, command } = data;
      
      const commandId = Date.now() + '-' + Math.random().toString(36).substr(2, 9);
      
      // Сохраняем команду
      await store.set(`command_${target_id}_${commandId}`, JSON.stringify({
        id: commandId,
        ...command,
        timestamp: Date.now(),
        status: 'pending'
      }));
      
      // Добавляем в очередь цели
      const queue = await store.get(`queue_${target_id}`) || '[]';
      const commands = JSON.parse(queue);
      commands.push(commandId);
      await store.set(`queue_${target_id}`, JSON.stringify(commands));
      
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true, command_id: commandId })
      };
    }

    // API: Получение команд для цели
    if (path.includes('/api/commands/') && method === 'GET') {
      const targetId = path.split('/').pop();
      const queue = await store.get(`queue_${targetId}`) || '[]';
      const commandIds = JSON.parse(queue);
      
      const commands = [];
      for (const commandId of commandIds) {
        const commandData = await store.get(`command_${targetId}_${commandId}`);
        if (commandData) {
          commands.push(JSON.parse(commandData));
        }
      }
      
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify(commands)
      };
    }

    // API: Подтверждение выполнения команды
    if (path.endsWith('/api/command-done') && method === 'POST') {
      const data = JSON.parse(event.body);
      const { command_id, target_id } = data;
      
      // Удаляем команду из очереди
      const queue = await store.get(`queue_${target_id}`) || '[]';
      let commands = JSON.parse(queue);
      commands = commands.filter(id => id !== command_id);
      await store.set(`queue_${target_id}`, JSON.stringify(commands));
      
      // Удаляем саму команду
      await store.set(`command_${target_id}_${command_id}`, null);
      
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true })
      };
    }

    // Статический файл (веб-панель)
    if (path === '/' || path === '/index.html') {
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'text/html' },
        body: require('fs').readFileSync('./index.html', 'utf8')
      };
    }

    return {
      statusCode: 404,
      headers,
      body: JSON.stringify({ error: 'Not found' })
    };
    
  } catch (error) {
    console.error('API Error:', error);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: error.message })
    };
  }
};