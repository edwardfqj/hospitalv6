const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const QRCode = require('qrcode');
const crypto = require('crypto');

// Configuración manual de la base de datos
const dbConfig = {
  host: 'localhost',
  user: 'root',
  password: 'Messi2002',
  database: 'agendamiento',
  port: 3306,
  dateStrings: true  // Return dates as strings to avoid timezone issues
};

const app = express();
const PORT = 3001;

// In-memory storage for enabled schedules percentage (not persisted to DB)
const porcentajesHabilitados = new Map(); // Key: medi_id, Value: porcentaje (0-100)

// Helper function to clean duplicated names (e.g., "Juan Juan" -> "Juan")
function limpiarNombreDuplicado(nombre) {
  if (!nombre) return nombre;
  
  const nombreLimpio = nombre.trim();
  
  // Separar en palabras
  const partes = nombreLimpio.split(/\s+/);
  const vistas = new Set(); // Palabras ya vistas (lowercase)
  const partesLimpias = [];
  
  for (const parte of partes) {
    const parteLower = parte.toLowerCase();
    // Solo agregar si NO hemos visto esta palabra antes
    if (!vistas.has(parteLower)) {
      vistas.add(parteLower);
      partesLimpias.push(parte);
    }
  }
  
  return partesLimpias.join(' ');
}

// Helper function to generate MD5 hash
function md5(text) {
  return crypto.createHash('md5').update(text).digest('hex');
}

// Helper function to combine nombre and apellido without duplication
// Handles cases where both fields contain the same info (e.g., "Juan Pérez" in both)
function combinarNombreApellido(nombres, apellidos) {
  const nombreCompleto = `${nombres || ''} ${apellidos || ''}`.trim();
  if (!nombreCompleto) return '';
  
  // Split into words
  const partes = nombreCompleto.split(/\s+/);
  
  // Remove duplicates while preserving order (case-insensitive)
  const vistas = new Set();
  const partesLimpias = [];
  
  for (const parte of partes) {
    const lower = parte.toLowerCase();
    if (!vistas.has(lower)) {
      vistas.add(lower);
      partesLimpias.push(parte);
    }
  }
  
  return partesLimpias.join(' ');
}

// Middleware
app.use(cors());
app.use(express.json());

let db;

async function initDB() {
  try {
    console.log('🔍 Conectando a la base de datos...');
    db = await mysql.createConnection(dbConfig);
    console.log('✅ Conectado a MySQL database');
    
    // Test connection
    const [rows] = await db.execute('SELECT 1');
    console.log('✅ Database test query successful');
    
    // Agregar columna terminos_aceptados si no existe
    try {
      await db.execute('ALTER TABLE persona ADD COLUMN terminos_aceptados TINYINT(1) DEFAULT 0');
      console.log('✅ Columna terminos_aceptados agregada a tabla persona');
    } catch (err) {
      if (err.code === 'ER_DUP_FIELDNAME') {
        console.log('ℹ️ Columna terminos_aceptados ya existe en tabla persona');
      } else {
        throw err;
      }
    }
    
    // Test specialties query
    const [especialidades] = await db.execute(
      'SELECT espe_id, espe_nombre FROM especialidad WHERE espe_id IN (23, 25, 29, 32, 33, 133)'
    );
    console.log('🏥 Especialidades disponibles:', especialidades.length);
    
  } catch (error) {
    console.error('❌ Error connecting to database:', error.message);
    console.log('🔧 Verifica que MySQL esté corriendo y la base de datos "agendamiento" exista');
    process.exit(1);
  }
}

// Authentication endpoint
app.post('/api/auth/login', async (req, res) => {
  try {
    const { ci, fecha_nacimiento, clave, tipo } = req.body;
    
    // Login de Paciente (con cédula y fecha de nacimiento)
    if (tipo === 'paciente') {
      if (!ci || !fecha_nacimiento) {
        return res.status(400).json({ error: 'Cédula y fecha de nacimiento son requeridos' });
      }
      
      // Buscar persona por cédula y fecha de nacimiento
      const [rows] = await db.execute(
        `SELECT pers_id as id, pers_ci as ci, 
                pers_nombres, pers_apellidos,
                pers_fech_naci as fecha_nacimiento,
                COALESCE(habilitado, 1) as habilitado,
                COALESCE(terminos_aceptados, 0) as terminos_aceptados
         FROM persona 
         WHERE pers_ci = ? AND pers_fech_naci = ?`,
        [ci, fecha_nacimiento]
      );
      
      if (rows.length === 0) {
        return res.status(401).json({ error: 'Credenciales inválidas' });
      }
      
      const user = rows[0];
      console.log('📋 Usuario encontrado:', user);
      console.log('📋 terminos_aceptados del usuario:', user.terminos_aceptados);
      
      // Check if patient is disabled
      if (user.habilitado === 0) {
        return res.status(403).json({ 
          error: 'Usted se encuentra deshabilitado para el agendamiento en línea. Por favor acérquese presencialmente.',
          disabled: true
        });
      }
      
      // Combinar nombre y apellido sin duplicados
      user.nombre = combinarNombreApellido(user.pers_nombres, user.pers_apellidos);
      delete user.pers_nombres;
      delete user.pers_apellidos;
      
      res.json({
        ...user,
        role: 'PACIENTE'
      });
    }
    // Login de Administrador (con correo y contraseña)
    else if (tipo === 'admin') {
      if (!ci || !clave) {
        return res.status(400).json({ error: 'Correo y contraseña son requeridos' });
      }
      
      // Hashear la contraseña con MD5 para comparar con la base de datos
      const claveHash = md5(clave);
      console.log('🔐 Login admin - Correo:', ci, 'Clave hasheada:', claveHash);
      
      // Buscar usuario por correo y clave (hasheada)
      const [rows] = await db.execute(
        `SELECT user_id as id, user_ci as ci, user_nombre as nombre, user_correo as correo, user_clave as clave
         FROM usuario 
         WHERE user_correo = ? AND user_clave = ?`,
        [ci, claveHash]
      );
      
      if (rows.length === 0) {
        return res.status(401).json({ error: 'Credenciales inválidas' });
      }
      
      const user = rows[0];
      
      res.json({
        ...user,
        role: 'ADMINISTRADOR'
      });
    }
    else {
      return res.status(400).json({ error: 'Tipo de login no válido' });
    }
    
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Error en el servidor' });
  }
});

// Get all specialties (solo las habilitadas)
app.get('/api/especialidades', async (req, res) => {
  try {
    // Solo las especialidades habilitadas: 23, 25, 29, 32, 33, 133
    const especialidadesHabilitadas = [23, 25, 29, 32, 33, 133];
    const placeholders = especialidadesHabilitadas.map(() => '?').join(',');
    
    const [rows] = await db.execute(
      `SELECT espe_id as id, espe_nombre as nombre 
       FROM especialidad 
       WHERE espe_id IN (${placeholders}) 
       ORDER BY espe_nombre`,
      especialidadesHabilitadas
    );
    res.json(rows);
  } catch (error) {
    console.error('Error fetching specialties:', error);
    res.status(500).json({ error: 'Error fetching specialties' });
  }
});

// Endpoint para obtener médicos por especialidad
app.get('/api/medicos/:especialidad_id', async (req, res) => {
  try {
    const { especialidad_id } = req.params;
    const connection = await mysql.createConnection(dbConfig);
    
    const [medicos] = await connection.execute(`
      SELECT 
        medi_id as id,
        medi_nombre as nombre,
        medi_ci as ci,
        espe_id as especialidad_id,
        'Ingresar 30 min antes a enfermería para tomarse los signos vitales, después se le asignara el consultorio' as consultorio,
        'https://picsum.photos/seed/doctor${Math.random()}/200/200' as image
      FROM medico 
      WHERE espe_id = ?
      ORDER BY medi_nombre
    `, [especialidad_id]);
    
    // Limpiar nombres duplicados
    medicos.forEach(m => m.nombre = limpiarNombreDuplicado(m.nombre));
    
    await connection.end();
    res.json(medicos);
  } catch (error) {
    console.error('Error fetching doctors:', error);
    res.status(500).json({ error: 'Error fetching doctors' });
  }
});

// Get all doctors (optional)
app.get('/api/medicos', async (req, res) => {
  try {
    const [rows] = await db.execute(
      'SELECT m.medi_id as id, m.medi_nombre as nombre, m.espe_id as especialidad_id ' +
      'FROM medico m ORDER BY m.medi_nombre'
    );
    // Limpiar nombres duplicados
    rows.forEach(r => r.nombre = limpiarNombreDuplicado(r.nombre));
    res.json(rows);
  } catch (error) {
    console.error('Error fetching doctors:', error);
    res.status(500).json({ error: 'Error fetching doctors' });
  }
});

// Get doctor schedules
app.get('/api/schedules/:medico_id', async (req, res) => {
  try {
    const medicoId = req.params.medico_id;
    
    // Get agenda for the doctor
    const [agendaRows] = await db.execute(
      'SELECT agen_id, agen_fech_inic, agen_fech_fina, agen_dura_cita ' +
      'FROM agenda WHERE medi_id = ?',
      [medicoId]
    );
    
    if (agendaRows.length === 0) {
      return res.json([]);
    }
    
    const schedules = [];
    
    for (const agenda of agendaRows) {
      // Get jornada for this agenda
      const [jornadaRows] = await db.execute(
        'SELECT dia_id, jorn_hora_inic, jorn_hora_fina ' +
        'FROM jornada WHERE agen_id = ? ORDER BY dia_id',
        [agenda.agen_id]
      );
      
      schedules.push({
        agenda_id: agenda.agen_id,
        fecha_inicio: agenda.agen_fech_inic,
        fecha_fin: agenda.agen_fech_fina,
        duracion_cita: agenda.agen_dura_cita,
        jornadas: jornadaRows
      });
    }
    
    res.json(schedules);
  } catch (error) {
    console.error('Error fetching schedules:', error);
    res.status(500).json({ error: 'Error fetching schedules' });
  }
});

// Generate available slots for a doctor
app.get('/api/slots/:medico_id', async (req, res) => {
  try {
    const medicoId = req.params.medico_id;
    const { start_date, end_date } = req.query;
    
    const allSlots = [];
    
    // Minimum booking date: 30 days from now
    const minBookingDate = new Date();
    minBookingDate.setDate(minBookingDate.getDate() + 30);
    minBookingDate.setHours(0, 0, 0, 0);
    
    console.log(`📅 Fecha mínima para agendar: ${minBookingDate.toLocaleDateString('es-ES')}`);
    
    // Get enabled percentage from memory (default 100%)
    const porcentaje = porcentajesHabilitados.get(medicoId) || 100;
    
    // Generate slots from database (agenda + jornada)
    const [agendaRows] = await db.execute(
      'SELECT agen_id, agen_fech_inic, agen_fech_fina, agen_dura_cita ' +
      'FROM agenda WHERE medi_id = ?',
      [medicoId]
    );
    
    console.log(`📋 Médico ${medicoId} tiene ${agendaRows.length} agendas`);
    
    for (const agenda of agendaRows) {
      // Get jornada for this agenda
      const [jornadaRows] = await db.execute(
        'SELECT dia_id, jorn_hora_inic, jorn_hora_fina ' +
        'FROM jornada WHERE agen_id = ? ORDER BY dia_id',
        [agenda.agen_id]
      );
      
      const dayNames = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
      console.log(`📋 Agenda ${agenda.agen_id} tiene jornadas:`, jornadaRows.map(j => ({
        dia: dayNames[j.dia_id],
        hora_inic: j.jorn_hora_inic,
        hora_fina: j.jorn_hora_fina
      })));
      
      // Generate slots for each day in the agenda period
      // Parse dates from MySQL (handle both Date objects and strings)
      let startDate, endDate;
      
      if (agenda.agen_fech_inic instanceof Date) {
        startDate = new Date(agenda.agen_fech_inic);
        endDate = new Date(agenda.agen_fech_fina);
      } else if (typeof agenda.agen_fech_inic === 'string' && agenda.agen_fech_inic.includes('T')) {
        // MySQL datetime string with timezone - extract just the date part
        startDate = new Date(agenda.agen_fech_inic.split('T')[0] + 'T00:00:00');
        endDate = new Date(agenda.agen_fech_fina.split('T')[0] + 'T23:59:59');
      } else {
        // Plain date string YYYY-MM-DD
        startDate = new Date(agenda.agen_fech_inic + 'T00:00:00');
        endDate = new Date(agenda.agen_fech_fina + 'T23:59:59');
      }
      
      console.log('📅 Agenda:', {
        agen_id: agenda.agen_id,
        fech_inic: agenda.agen_fech_inic,
        fech_fina: agenda.agen_fech_fina,
        startDate: startDate.toLocaleDateString('es-ES'),
        endDate: endDate.toLocaleDateString('es-ES')
      });
      
      // Use provided date range or agenda date range
      const queryStartDate = start_date ? new Date(start_date + 'T00:00:00') : startDate;
      const queryEndDate = end_date ? new Date(end_date + 'T23:59:59') : endDate;
      
      console.log('📅 Query range:', {
        start_date,
        end_date,
        queryStart: queryStartDate.toLocaleDateString('es-ES'),
        queryEnd: queryEndDate.toLocaleDateString('es-ES')
      });
      
      // Adjust to agenda boundaries and minimum booking date
      let effectiveStartDate = queryStartDate < startDate ? startDate : queryStartDate;
      const effectiveEndDate = queryEndDate > endDate ? endDate : queryEndDate;
      
      // Apply minimum booking date filter (30 days in the future)
      if (effectiveStartDate < minBookingDate) {
        effectiveStartDate = minBookingDate;
      }
      
      console.log('📅 Effective range:', {
        start: effectiveStartDate.toLocaleDateString('es-ES'),
        end: effectiveEndDate.toLocaleDateString('es-ES'),
        minBooking: minBookingDate.toLocaleDateString('es-ES')
      });
      
      let currentDate = new Date(effectiveStartDate);
      currentDate.setHours(0, 0, 0, 0);
      
      let daysProcessed = 0;
      const maxDays = 100; // Safety limit
      
      while (currentDate <= effectiveEndDate && daysProcessed < maxDays) {
        const dayOfWeek = currentDate.getDay(); // JavaScript: 0 = Sunday, 1 = Monday, ..., 6 = Saturday
        
        // Convert to jornada table format: 0 = Monday, ..., 6 = Sunday
        const jornadaDayId = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
        
        const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
        
        // Check if this doctor works on this day
        const jornada = jornadaRows.find(j => j.dia_id === jornadaDayId);
        
        console.log(`📅 Procesando día: ${currentDate.toLocaleDateString('es-ES')} (${dayNames[dayOfWeek]}) - jornadaDayId: ${jornadaDayId}, trabaja: ${!!jornada}`);
        
        if (jornada) {
          const [startHour, startMin] = jornada.jorn_hora_inic.split(':').map(Number);
          const [endHour, endMin] = jornada.jorn_hora_fina.split(':').map(Number);
          
          // Apply percentage to reduce available time
          const totalMinutes = (endHour * 60 + endMin) - (startHour * 60 + startMin);
          const availableMinutes = Math.floor(totalMinutes * (porcentaje / 100));
          const adjustedEndMinutes = startHour * 60 + startMin + availableMinutes;
          const adjustedEndHour = Math.floor(adjustedEndMinutes / 60);
          const adjustedEndMin = adjustedEndMinutes % 60;
          
          let slotTime = new Date(currentDate);
          slotTime.setHours(startHour, startMin, 0, 0);
          
          const endTime = new Date(currentDate);
          endTime.setHours(adjustedEndHour, adjustedEndMin, 0, 0);
          
          // Generate slots
          while (slotTime < endTime) {
            const slotEndTime = new Date(slotTime);
            slotEndTime.setMinutes(slotTime.getMinutes() + agenda.agen_dura_cita);
            
            if (slotEndTime <= endTime) {
              // Format time as HH:MM (24-hour format, zero-padded)
              const hours = slotTime.getHours().toString().padStart(2, '0');
              const minutes = slotTime.getMinutes().toString().padStart(2, '0');
              const timeStr = `${hours}:${minutes}`;
              
              const endHours = slotEndTime.getHours().toString().padStart(2, '0');
              const endMinutes = slotEndTime.getMinutes().toString().padStart(2, '0');
              const endTimeStr = `${endHours}:${endMinutes}`;
              
              allSlots.push({
                id: `${medicoId}-${slotTime.getTime()}`,
                doctorId: medicoId,
                date: slotTime.toISOString().split('T')[0],
                time: timeStr,
                endTime: endTimeStr,
                duration: agenda.agen_dura_cita,
                isBooked: false
              });
            }
            
            slotTime.setMinutes(slotTime.getMinutes() + agenda.agen_dura_cita);
          }
        }
        
        currentDate.setDate(currentDate.getDate() + 1);
        daysProcessed++;
      }
      
      console.log(`📊 Total días procesados: ${daysProcessed}, slots generados: ${allSlots.length}`);
    }
    
    // Sort slots by date and time
    allSlots.sort((a, b) => {
      const dateCompare = a.date.localeCompare(b.date);
      if (dateCompare !== 0) return dateCompare;
      return a.time.localeCompare(b.time);
    });
    
    res.json(allSlots);
  } catch (error) {
    console.error('Error generating slots:', error);
    res.status(500).json({ error: 'Error generating slots' });
  }
});

// Create new appointment (cita)
app.post('/api/citas', async (req, res) => {
  try {
    const { 
      medico_id, 
      especialidad_id, 
      fecha, 
      time, 
      paciente_id,
      duracion 
    } = req.body;
    
    console.log('📝 Creando nueva cita:', { medico_id, especialidad_id, fecha, time, paciente_id, duracion });
    
    // Calculate day of week first
    // Parse date properly - fecha is "YYYY-MM-DD", time is "HH:MM"
    const fechaDate = new Date(fecha + 'T' + time + ':00');
    const dayOfWeek = fechaDate.getDay(); // JavaScript: 0 = Sunday, 1 = Monday, etc.
    const diaSemana = dayOfWeek === 0 ? 6 : dayOfWeek - 1; // Convert to jornada format
    
    console.log('📅 Fecha completa:', fechaDate.toISOString());
    console.log('📅 Día de la semana - JavaScript:', dayOfWeek, '(0=Dom, 1=Lun, ..., 6=Sab)');
    console.log('📅 Día convertido para jornada:', diaSemana, '(0=Lun, ..., 6=Dom)');
    
    // 1. Find agenda that has jornada for this specific day and time
    console.log('🔍 Buscando agenda con:', {
      medico_id,
      fecha,
      diaSemana,
      hora: time + ':00'
    });
    
    const [agendas] = await db.execute(
      `SELECT a.agen_id, a.agen_dura_cita, a.agen_fech_inic, a.agen_fech_fina
       FROM agenda a
       JOIN jornada j ON a.agen_id = j.agen_id
       WHERE a.medi_id = ? 
       AND a.agen_fech_inic <= ? 
       AND a.agen_fech_fina >= ?
       AND j.dia_id = ?
       AND j.jorn_hora_inic <= ?
       AND j.jorn_hora_fina >= ?
       LIMIT 1`,
      [medico_id, fecha, fecha, diaSemana, time + ':00', time + ':00']
    );
    
    console.log('📊 Agendas encontradas:', agendas.length);
    
    if (agendas.length === 0) {
      // Debug: Check what agendas exist for this doctor
      const [allAgendas] = await db.execute(
        'SELECT agen_id, agen_fech_inic, agen_fech_fina FROM agenda WHERE medi_id = ?',
        [medico_id]
      );
      console.log('📋 Todas las agendas del médico:', allAgendas);
      
      // Check jornadas for each agenda
      for (const ag of allAgendas) {
        const [jornadas] = await db.execute(
          'SELECT dia_id, jorn_hora_inic, jorn_hora_fina FROM jornada WHERE agen_id = ?',
          [ag.agen_id]
        );
        console.log(`📋 Jornadas de agenda ${ag.agen_id}:`, jornadas);
      }
      
      return res.status(400).json({ error: 'No hay agenda disponible para este médico en la fecha y hora seleccionada' });
    }
    
    const agenda = agendas[0];
    console.log('✅ Agenda encontrada con jornada:', agenda);
    
    // 2. Get the jornada details
    const [jornadas] = await db.execute(
      `SELECT jorn_id, cons_id 
       FROM jornada 
       WHERE agen_id = ? 
       AND dia_id = ?
       AND jorn_hora_inic <= ?
       AND jorn_hora_fina >= ?
       LIMIT 1`,
      [agenda.agen_id, diaSemana, time + ':00', time + ':00']
    );
    
    if (jornadas.length === 0) {
      return res.status(400).json({ error: 'No hay jornada disponible para este médico en el horario seleccionado' });
    }
    
    const jornada = jornadas[0];
    console.log('✅ Jornada encontrada:', jornada);
    
    // 3. Insertar la cita en la base de datos
    const citaFecha = `${fecha} ${time}:00`;
    const citaTiempo = duracion || agenda.agen_dura_cita || 20;
    const consId = jornada.cons_id || Math.floor(Math.random() * 10) + 1;
    const estaCitaId = 1; // Estado: Reservada
    
    console.log('═══════════════════════════════════════════════════════════');
    console.log('📝 INSERTANDO CITA EN BASE DE DATOS:');
    console.log('  - Fecha/Hora:', citaFecha);
    console.log('  - Médico ID:', medico_id);
    console.log('  - Paciente ID:', paciente_id);
    console.log('  - Especialidad ID:', especialidad_id);
    console.log('  - Duración:', citaTiempo, 'minutos');
    console.log('═══════════════════════════════════════════════════════════');
    
    const [result] = await db.execute(
      `INSERT INTO cita (
        hosp_id, agen_id, jorn_id, medi_id, cons_id, espe_id, 
        cita_fecha, cita_tiempo, cita_activa, pers_id, 
        proc_cita_id, esta_cita_id, cita_fech_crea
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        1, // hosp_id
        agenda.agen_id,
        jornada.jorn_id,
        medico_id,
        consId,
        especialidad_id,
        citaFecha,
        citaTiempo,
        1, // cita_activa = 1 (Reservada)
        paciente_id,
        6, // proc_cita_id
        estaCitaId
      ]
    );
    
    const citaId = result.insertId;
    console.log('═══════════════════════════════════════════════════════════');
    console.log('✅ CITA INSERTADA EXITOSAMENTE:');
    console.log('  - ID de la cita:', citaId);
    console.log('  - Fecha/Hora:', citaFecha);
    console.log('  - Timestamp:', new Date().toISOString());
    console.log('═══════════════════════════════════════════════════════════');
    
    // 4. Generate 10-digit random number for QR code
    const codigoAleatorio = Math.floor(1000000000 + Math.random() * 9000000000).toString();
    console.log('✅ Código aleatorio generado:', codigoAleatorio);
    
    // Generate QR code from the 10-digit number
    const qrCodeString = await QRCode.toDataURL(codigoAleatorio);
    console.log('✅ Código QR generado');
    
    // Insert into agendamientoqr table with the 10-digit code
    await db.execute(
      `INSERT INTO agendamientoqr (pers_id, codigo, cita_id) 
       VALUES (?, ?, ?)`,
      [paciente_id, codigoAleatorio, citaId]
    );
    console.log('✅ Registro insertado en agendamientoqr');
    
    // 5. Retornar la cita creada
    res.status(201).json({
      success: true,
      cita_id: citaId,
      message: 'Cita registrada exitosamente',
      codigo_qr: codigoAleatorio,
      qr_image: qrCodeString,
      cita: {
        id: citaId.toString(),
        medico_id,
        especialidad_id,
        date: fecha,
        time,
        patientId: paciente_id,
        bookingDate: new Date().toISOString(),
        agen_id: agenda.agen_id,
        jorn_id: jornada.jorn_id,
        cons_id: consId,
        cita_activa: 1
      }
    });
    
  } catch (error) {
    console.error('❌ Error creating cita:', error);
    
    // Handle duplicate entry error
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ 
        error: 'Ya tiene una cita programada con este médico en la misma fecha y hora',
        details: error.message 
      });
    }
    
    res.status(500).json({ error: 'Error al registrar la cita', details: error.message });
  }
});

// Get patient's last subsecuente appointment
app.get('/api/pacientes/:pers_id/ultima-cita', async (req, res) => {
  try {
    const { pers_id } = req.params;
    
    console.log('🔍 Buscando última cita subsecuente para paciente:', pers_id);
    
    // Buscar la última cita del paciente que sea SUBSECUENTE
    // proc_cita_nombre = 'SUBSECUENTE' o proc_cita_primera_vez IS NULL (no es primera vez)
    const [citas] = await db.execute(`
      SELECT c.cita_id, c.pers_id, c.espe_id, c.cita_fecha, c.proc_cita_id,
             e.espe_nombre, pc.proc_cita_nombre
      FROM cita c
      JOIN especialidad e ON c.espe_id = e.espe_id
      JOIN procedimiento_cita pc ON c.proc_cita_id = pc.proc_cita_id
      WHERE c.pers_id = ?
      AND pc.proc_cita_nombre = 'SUBSECUENTE'
      ORDER BY c.cita_fecha DESC
      LIMIT 1
    `, [pers_id]);
    
    if (citas.length === 0) {
      console.log('ℹ️ Paciente no tiene citas subsecuentes previas');
      return res.json({ 
        tieneCitaSubsecuente: false,
        mensaje: 'Paciente no tiene citas subsecuentes previas'
      });
    }
    
    const ultimaCita = citas[0];
    console.log('✅ Última cita subsecuente encontrada:', ultimaCita);
    
    res.json({
      tieneCitaSubsecuente: true,
      especialidad_id: ultimaCita.espe_id,
      especialidad_nombre: ultimaCita.espe_nombre,
      cita_fecha: ultimaCita.cita_fecha,
      proc_cita_id: ultimaCita.proc_cita_id
    });
    
  } catch (error) {
    console.error('❌ Error buscando última cita:', error);
    res.status(500).json({ error: 'Error al buscar última cita', details: error.message });
  }
});

// ============ ADMIN ENDPOINTS ============

// Create new agenda for a doctor
app.post('/api/admin/agendas', async (req, res) => {
  try {
    const { medi_id, fecha_inicio, fecha_fin, duracion_cita } = req.body;
    
    console.log('📅 Creando nueva agenda:', { medi_id, fecha_inicio, fecha_fin, duracion_cita });
    
    if (!medi_id || !fecha_inicio || !fecha_fin) {
      return res.status(400).json({ error: 'Faltan campos requeridos: medi_id, fecha_inicio, fecha_fin' });
    }
    
    const [result] = await db.execute(
      `INSERT INTO agenda (hosp_id, medi_id, agen_fech_inic, agen_fech_fina, agen_dura_cita, stat_agen_id, user_id) 
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [1, medi_id, fecha_inicio, fecha_fin, duracion_cita || 20, 1, 1]
    );
    
    console.log('✅ Agenda creada con ID:', result.insertId);
    
    res.json({
      success: true,
      agen_id: result.insertId,
      message: 'Agenda creada exitosamente'
    });
    
  } catch (error) {
    console.error('❌ Error creando agenda:', error);
    res.status(500).json({ error: 'Error al crear agenda', details: error.message });
  }
});

// Get agendas by doctor
app.get('/api/admin/agendas/:medi_id', async (req, res) => {
  try {
    const { medi_id } = req.params;
    
    const [agendas] = await db.execute(
      `SELECT agen_id, hosp_id, medi_id, agen_fech_inic, agen_fech_fina, agen_dura_cita 
       FROM agenda WHERE medi_id = ? ORDER BY agen_fech_inic DESC`,
      [medi_id]
    );
    
    res.json(agendas);
    
  } catch (error) {
    console.error('❌ Error obteniendo agendas:', error);
    res.status(500).json({ error: 'Error al obtener agendas', details: error.message });
  }
});

// Delete agenda and its jornadas
app.delete('/api/admin/agendas/:agen_id', async (req, res) => {
  try {
    const { agen_id } = req.params;
    
    console.log('🗑️ Eliminando agenda:', agen_id);
    
    // First delete all jornadas for this agenda
    await db.execute('DELETE FROM jornada WHERE agen_id = ?', [agen_id]);
    
    // Then delete the agenda
    const [result] = await db.execute('DELETE FROM agenda WHERE agen_id = ?', [agen_id]);
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Agenda no encontrada' });
    }
    
    console.log('✅ Agenda eliminada:', agen_id);
    
    res.json({ success: true, message: 'Agenda eliminada exitosamente' });
    
  } catch (error) {
    console.error('❌ Error eliminando agenda:', error);
    res.status(500).json({ error: 'Error al eliminar agenda', details: error.message });
  }
});

// Delete jornada
app.delete('/api/admin/jornadas/:jorn_id', async (req, res) => {
  try {
    const { jorn_id } = req.params;
    
    console.log('🗑️ Eliminando jornada:', jorn_id);
    
    const [result] = await db.execute('DELETE FROM jornada WHERE jorn_id = ?', [jorn_id]);
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Jornada no encontrada' });
    }
    
    console.log('✅ Jornada eliminada:', jorn_id);
    
    res.json({ success: true, message: 'Jornada eliminada exitosamente' });
    
  } catch (error) {
    console.error('❌ Error eliminando jornada:', error);
    res.status(500).json({ error: 'Error al eliminar jornada', details: error.message });
  }
});

// Create new jornada for an agenda
app.post('/api/admin/jornadas', async (req, res) => {
  try {
    const { agen_id, dia_id, hora_inicio, hora_fin, espe_id, cons_id } = req.body;
    
    console.log('🗓️ Creando nueva jornada:', { agen_id, dia_id, hora_inicio, hora_fin, espe_id, cons_id });
    
    // dia_id can be 0 (Monday), so check for undefined/null specifically
    if (!agen_id || (dia_id === undefined || dia_id === null) || !hora_inicio || !hora_fin) {
      return res.status(400).json({ error: 'Faltan campos requeridos: agen_id, dia_id, hora_inicio, hora_fin' });
    }
    
    // Get espe_id from the agenda's medico
    const [agendaRows] = await db.execute(
      `SELECT m.espe_id FROM agenda a JOIN medico m ON a.medi_id = m.medi_id WHERE a.agen_id = ?`,
      [agen_id]
    );
    
    const medicoEspeId = agendaRows.length > 0 ? agendaRows[0].espe_id : 1;
    
    const [result] = await db.execute(
      `INSERT INTO jornada (agen_id, dia_id, jorn_hora_inic, jorn_hora_fina, espe_id, cons_id, user_id) 
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [agen_id, dia_id, hora_inicio, hora_fin, espe_id || medicoEspeId, cons_id || 1, 1]
    );
    
    console.log('✅ Jornada creada con ID:', result.insertId);
    
    res.json({
      success: true,
      jorn_id: result.insertId,
      message: 'Jornada creada exitosamente'
    });
    
  } catch (error) {
    console.error('❌ Error creando jornada:', error);
    res.status(500).json({ error: 'Error al crear jornada', details: error.message });
  }
});

// Get jornadas by agenda
app.get('/api/admin/jornadas/:agen_id', async (req, res) => {
  try {
    const { agen_id } = req.params;
    
    const [jornadas] = await db.execute(
      `SELECT jorn_id, agen_id, dia_id, jorn_hora_inic, jorn_hora_fina, espe_id, cons_id 
       FROM jornada WHERE agen_id = ? ORDER BY dia_id`,
      [agen_id]
    );
    
    res.json(jornadas);
    
  } catch (error) {
    console.error('❌ Error obteniendo jornadas:', error);
    res.status(500).json({ error: 'Error al obtener jornadas', details: error.message });
  }
});

// Enable doctor schedules by percentage (saves in database)
app.post('/api/admin/habilitar-horarios', async (req, res) => {
  try {
    const { medi_id, porcentaje } = req.body;
    
    console.log('⏰ Habilitando horarios por porcentaje:', { medi_id, porcentaje });
    
    if (!medi_id || porcentaje === undefined) {
      return res.status(400).json({ error: 'Faltan campos requeridos: medi_id, porcentaje' });
    }
    
    // Save percentage to database in medico table
    await db.execute(
      'UPDATE medico SET porc = ? WHERE medi_id = ?',
      [porcentaje, medi_id]
    );
    
    // Also save to in-memory storage for backwards compatibility
    porcentajesHabilitados.set(medi_id.toString(), porcentaje);
    
    console.log('✅ Porcentaje habilitado para médico', medi_id, ':', porcentaje + '%');
    
    res.json({
      success: true,
      message: `Horarios habilitados al ${porcentaje}% para el médico ${medi_id}`,
      medi_id: medi_id,
      porcentaje: porcentaje
    });
    
  } catch (error) {
    console.error('❌ Error habilitando horarios:', error);
    res.status(500).json({ error: 'Error al habilitar horarios', details: error.message });
  }
});

// Get enabled percentage for a doctor (from database)
app.get('/api/admin/porcentaje-habilitado/:medi_id', async (req, res) => {
  try {
    const { medi_id } = req.params;
    
    // Get percentage from database
    const [rows] = await db.execute(
      'SELECT porc FROM medico WHERE medi_id = ?',
      [medi_id]
    );
    
    const porcentaje = rows.length > 0 ? (rows[0].porc || 100) : 100; // Default 100%
    
    res.json({ medi_id, porcentaje });
    
  } catch (error) {
    console.error('❌ Error obteniendo porcentaje:', error);
    res.status(500).json({ error: 'Error al obtener porcentaje', details: error.message });
  }
});

// Search doctors with optional search parameter
app.get('/api/admin/medicos', async (req, res) => {
  try {
    const { search } = req.query;
    
    let query = `
      SELECT m.medi_id, m.medi_nombre, m.medi_ci, m.espe_id, e.espe_nombre, m.porc,
             (SELECT COUNT(*) FROM agenda a WHERE a.medi_id = m.medi_id) as total_agendas,
             (SELECT COUNT(*) FROM jornada j JOIN agenda a ON j.agen_id = a.agen_id WHERE a.medi_id = m.medi_id) as total_jornadas
      FROM medico m
      JOIN especialidad e ON m.espe_id = e.espe_id`;
    
    const params = [];
    
    if (search && search.trim()) {
      const searchTerm = `%${search.trim()}%`;
      query += ` WHERE m.medi_nombre LIKE ? OR m.medi_ci LIKE ?`;
      params.push(searchTerm, searchTerm);
    }
    
    query += ` ORDER BY m.medi_nombre LIMIT 20`;
    
    const [medicos] = await db.execute(query, params);
    
    // Limpiar nombres duplicados
    medicos.forEach(m => m.medi_nombre = limpiarNombreDuplicado(m.medi_nombre));
    
    res.json(medicos);
    
  } catch (error) {
    console.error('❌ Error obteniendo médicos:', error);
    res.status(500).json({ error: 'Error al obtener médicos', details: error.message });
  }
});

// Get citas by paciente
app.get('/api/citas/paciente/:pers_id', async (req, res) => {
  try {
    const { pers_id } = req.params;
    
    console.log('📋 Obteniendo citas para paciente:', pers_id);
    
    // Get current date to filter only future appointments
    const now = new Date();
    const currentDate = now.toISOString().split('T')[0];
    const currentTime = now.toTimeString().split(' ')[0].substring(0, 5);
    
    const [citas] = await db.execute(
      `SELECT c.cita_id, c.cita_fecha, c.cita_fech_crea, c.pers_id, c.medi_id, c.espe_id, c.esta_cita_id,
              m.medi_nombre, e.espe_nombre, ec.esta_cita_nombre,
              aq.codigo as codigo_qr
       FROM cita c
       JOIN medico m ON c.medi_id = m.medi_id
       JOIN especialidad e ON c.espe_id = e.espe_id
       JOIN estado_cita ec ON c.esta_cita_id = ec.esta_cita_id
       JOIN agendamientoqr aq ON aq.cita_id = c.cita_id
       WHERE c.pers_id = ? AND c.esta_cita_id = 1
         AND (DATE(c.cita_fecha) > ? OR (DATE(c.cita_fecha) = ? AND TIME(c.cita_fecha) > ?))
       ORDER BY c.cita_fecha ASC`,
      [pers_id, currentDate, currentDate, currentTime + ':00']
    );
    
    // Limpiar nombres duplicados de médicos
    citas.forEach(c => c.medi_nombre = limpiarNombreDuplicado(c.medi_nombre));
    
    console.log('✅ Citas futuras encontradas:', citas.length);
    res.json(citas);
    
  } catch (error) {
    console.error('❌ Error obteniendo citas del paciente:', error);
    res.status(500).json({ error: 'Error al obtener citas del paciente', details: error.message });
  }
});

// Get citas by medico for admin
app.get('/api/admin/citas/:medi_id', async (req, res) => {
  try {
    const { medi_id } = req.params;
    
    console.log('📋 Obteniendo citas para médico:', medi_id);
    
    const [citas] = await db.execute(
      `SELECT c.cita_id, c.cita_fecha, c.pers_id, c.medi_id, c.espe_id, c.esta_cita_id,
              p.pers_nombres, p.pers_apellidos, e.espe_nombre, ec.esta_cita_nombre
       FROM cita c
       JOIN persona p ON c.pers_id = p.pers_id
       JOIN especialidad e ON c.espe_id = e.espe_id
       JOIN estado_cita ec ON c.esta_cita_id = ec.esta_cita_id
       WHERE c.medi_id = ?
       ORDER BY c.cita_fecha DESC
       LIMIT 50`,
      [medi_id]
    );
    
    // Combinar nombres y apellidos sin duplicados
    citas.forEach(c => {
      c.paciente_nombre = combinarNombreApellido(c.pers_nombres, c.pers_apellidos);
      delete c.pers_nombres;
      delete c.pers_apellidos;
    });
    
    console.log('✅ Citas encontradas:', citas.length);
    res.json(citas);
    
  } catch (error) {
    console.error('❌ Error obteniendo citas:', error);
    res.status(500).json({ error: 'Error al obtener citas', details: error.message });
  }
});

// Admin cancel cita (change status, don't delete)
app.put('/api/admin/citas/:cita_id/cancelar', async (req, res) => {
  try {
    const { cita_id } = req.params;
    const { motivo } = req.body;
    
    console.log('🚫 Admin cancelando cita con ID:', cita_id);
    
    // Get cita details before updating
    const [citaRows] = await db.execute(
      `SELECT c.pers_id, c.medi_id, c.espe_id, DATE(c.cita_fecha) as fecha_cita, 
              p.pers_nombres, p.pers_apellidos, m.medi_nombre, e.espe_nombre
       FROM cita c
       JOIN persona p ON c.pers_id = p.pers_id
       JOIN medico m ON c.medi_id = m.medi_id
       JOIN especialidad e ON c.espe_id = e.espe_id
       WHERE c.cita_id = ?`,
      [cita_id]
    );
    
    if (citaRows.length === 0) {
      return res.status(404).json({ error: 'Cita no encontrada' });
    }
    
    const cita = citaRows[0];
    // Combinar nombres y apellidos sin duplicados
    cita.paciente_nombre = combinarNombreApellido(cita.pers_nombres, cita.pers_apellidos);
    delete cita.pers_nombres;
    delete cita.pers_apellidos;
    cita.medi_nombre = limpiarNombreDuplicado(cita.medi_nombre);
    
    // Update cita status to 5 (Cancelada)
    await db.execute(
      'UPDATE cita SET esta_cita_id = 5 WHERE cita_id = ?',
      [cita_id]
    );
    
    console.log('✅ Cita cancelada por administrador');
    
    res.json({
      success: true,
      message: 'Cita cancelada exitosamente',
      cita_id: cita_id,
      cita: cita
    });
    
  } catch (error) {
    console.error('❌ Error cancelando cita:', error);
    res.status(500).json({ error: 'Error al cancelar la cita', details: error.message });
  }
});

// Get patient notifications (cancelled citas)
app.get('/api/pacientes/:pers_id/notificaciones', async (req, res) => {
  try {
    const { pers_id } = req.params;
    
    console.log('🔔 Obteniendo notificaciones para paciente:', pers_id);
    
    // Get current date to filter only future appointments
    const now = new Date();
    const currentDate = now.toISOString().split('T')[0];
    const currentTime = now.toTimeString().split(' ')[0].substring(0, 5);
    
    // Get cancelled citas for this patient that haven't been read AND are in the future
    const [citas] = await db.execute(
      `SELECT c.cita_id, c.cita_fecha, c.pers_id, c.medi_id, c.espe_id,
              m.medi_nombre, e.espe_nombre, ec.esta_cita_nombre
       FROM cita c
       JOIN medico m ON c.medi_id = m.medi_id
       JOIN especialidad e ON c.espe_id = e.espe_id
       JOIN estado_cita ec ON c.esta_cita_id = ec.esta_cita_id
       WHERE c.pers_id = ? AND c.esta_cita_id = 5
         AND (DATE(c.cita_fecha) > ? OR (DATE(c.cita_fecha) = ? AND TIME(c.cita_fecha) > ?))
       ORDER BY c.cita_fecha ASC`,
      [pers_id, currentDate, currentDate, currentTime + ':00']
    );
    
    // Limpiar nombres duplicados de médicos
    citas.forEach(c => c.medi_nombre = limpiarNombreDuplicado(c.medi_nombre));
    
    console.log('✅ Notificaciones encontradas:', citas.length);
    
    res.json({
      success: true,
      notificaciones: citas,
      total: citas.length
    });
    
  } catch (error) {
    console.error('❌ Error obteniendo notificaciones:', error);
    res.status(500).json({ error: 'Error al obtener notificaciones', details: error.message });
  }
});

// Mark notifications as read (change status from 5 to 6 - Reagendada)
app.put('/api/pacientes/:pers_id/notificaciones/leer', async (req, res) => {
  try {
    const { pers_id } = req.params;
    
    console.log('📖 Marcando notificaciones como leídas para paciente:', pers_id);
    
    // Update cancelled citas to mark them as read (change to status 6)
    await db.execute(
      'UPDATE cita SET esta_cita_id = 6 WHERE pers_id = ? AND esta_cita_id = 5',
      [pers_id]
    );
    
    console.log('✅ Notificaciones marcadas como leídas');
    
    res.json({
      success: true,
      message: 'Notificaciones marcadas como leídas'
    });
    
  } catch (error) {
    console.error('❌ Error marcando notificaciones como leídas:', error);
    res.status(500).json({ error: 'Error al marcar notificaciones como leídas', details: error.message });
  }
});

// Delete appointment (cita) - Patient cancels their own cita
app.delete('/api/citas/:cita_id', async (req, res) => {
  try {
    const { cita_id } = req.params;
    
    console.log('🗑️ Paciente cancelando cita con ID:', cita_id);
    
    // Get cita details before deleting to check status
    const [citaRows] = await db.execute(
      'SELECT pers_id, esta_cita_id FROM cita WHERE cita_id = ?',
      [cita_id]
    );
    
    if (citaRows.length === 0) {
      return res.status(404).json({ error: 'Cita no encontrada' });
    }
    
    const pers_id = citaRows[0].pers_id;
    const esta_cita_id = citaRows[0].esta_cita_id;
    
    // Check if the cita being canceled is reserved (estado 1 = reservada)
    const isReservedCita = esta_cita_id === 1;
    
    // Delete from agendamientoqr table using cita_id
    await db.execute(
      'DELETE FROM agendamientoqr WHERE cita_id = ?',
      [cita_id]
    );
    console.log('✅ Registro eliminado de agendamientoqr');
    
    // Delete the cita
    const [result] = await db.execute(
      'DELETE FROM cita WHERE cita_id = ?',
      [cita_id]
    );
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Cita no encontrada' });
    }
    
    // If patient is canceling a reserved cita, disable them
    let patientDisabled = false;
    if (isReservedCita) {
      await db.execute(
        'UPDATE persona SET habilitado = 0 WHERE pers_id = ?',
        [pers_id]
      );
      patientDisabled = true;
      console.log('⚠️ Paciente deshabilitado por cancelar una cita reservada');
    }
    
    console.log('✅ Cita cancelada exitosamente');
    
    res.json({
      success: true,
      message: 'Cita cancelada exitosamente',
      cita_id: cita_id,
      patientDisabled: patientDisabled,
      warning: patientDisabled ? 'Se le ha deshabilitado el acceso al sistema. Por favor acérquese presencialmente.' : null
    });
    
  } catch (error) {
    console.error('❌ Error deleting cita:', error);
    res.status(500).json({ error: 'Error al eliminar la cita', details: error.message });
  }
});

// Check if patient has completed citas (for warning before cancel)
app.get('/api/pacientes/:pers_id/has-completed-citas', async (req, res) => {
  try {
    const { pers_id } = req.params;
    
    const [result] = await db.execute(
      'SELECT COUNT(*) as count FROM cita WHERE pers_id = ? AND esta_cita_id = 4',
      [pers_id]
    );
    
    const hasCompletedCitas = result[0].count > 0;
    
    res.json({
      hasCompletedCitas,
      count: result[0].count
    });
    
  } catch (error) {
    console.error('❌ Error checking completed citas:', error);
    res.status(500).json({ error: 'Error al verificar citas completadas', details: error.message });
  }
});

// Search patients with optional search parameter
app.get('/api/admin/pacientes', async (req, res) => {
  try {
    const { search } = req.query;
    
    let query = `
      SELECT pers_id, pers_ci, pers_nombres, pers_apellidos, 
             COALESCE(habilitado, 1) as habilitado
      FROM persona`;
    
    const params = [];
    
    if (search && search.trim()) {
      const searchTerm = `%${search.trim()}%`;
      query += ` WHERE pers_ci LIKE ? OR pers_nombres LIKE ? OR pers_apellidos LIKE ?`;
      params.push(searchTerm, searchTerm, searchTerm);
    }
    
    query += ` ORDER BY pers_nombres, pers_apellidos LIMIT 20`;
    
    const [pacientes] = await db.execute(query, params);
    
    // Combinar nombres y apellidos sin duplicados
    pacientes.forEach(p => {
      p.nombre = combinarNombreApellido(p.pers_nombres, p.pers_apellidos);
      delete p.pers_nombres;
      delete p.pers_apellidos;
    });
    
    res.json(pacientes);
    
  } catch (error) {
    console.error('❌ Error obteniendo pacientes:', error);
    res.status(500).json({ error: 'Error al obtener pacientes', details: error.message });
  }
});

// Update patient habilitado status
app.put('/api/admin/pacientes/:pers_id/habilitado', async (req, res) => {
  try {
    const { pers_id } = req.params;
    const { habilitado } = req.body;
    
    if (habilitado === undefined || ![0, 1].includes(habilitado)) {
      return res.status(400).json({ error: 'El campo habilitado debe ser 0 o 1' });
    }
    
    await db.execute(
      'UPDATE persona SET habilitado = ? WHERE pers_id = ?',
      [habilitado, pers_id]
    );
    
    console.log(`✅ Paciente ${pers_id} ${habilitado === 1 ? 'habilitado' : 'deshabilitado'}`);
    
    res.json({
      success: true,
      message: `Paciente ${habilitado === 1 ? 'habilitado' : 'deshabilitado'} exitosamente`,
      pers_id: pers_id,
      habilitado: habilitado
    });
    
  } catch (error) {
    console.error('❌ Error actualizando estado del paciente:', error);
    res.status(500).json({ error: 'Error al actualizar estado del paciente', details: error.message });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Aceptar términos y condiciones
app.post('/api/paciente/aceptar-terminos', async (req, res) => {
  try {
    const { pers_id } = req.body;
    
    console.log('📋 Recibida solicitud para aceptar términos - pers_id:', pers_id);
    
    if (!pers_id) {
      return res.status(400).json({ error: 'ID de persona requerido' });
    }
    
    const [result] = await db.execute(
      'UPDATE persona SET terminos_aceptados = 1 WHERE pers_id = ?',
      [pers_id]
    );
    
    console.log('✅ Términos actualizados en BD - resultado:', result);
    
    res.json({ success: true, message: 'Términos aceptados correctamente' });
    
  } catch (error) {
    console.error('❌ Error aceptando términos:', error);
    res.status(500).json({ error: 'Error al aceptar términos', details: error.message });
  }
});

// Start server
initDB().then(() => {
  app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    console.log(`📊 Database: ${dbConfig.database}@${dbConfig.host}:${dbConfig.port}`);
    console.log(`🔧 Test endpoint: http://localhost:${PORT}/api/health`);
  });
});

module.exports = app;
