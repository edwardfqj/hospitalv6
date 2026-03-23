-- Script para modificar la tabla agendamientoqr
-- Ejecutar este script en MySQL para actualizar la estructura de la tabla

-- 1. Eliminar las columnas que ya no se necesitan
ALTER TABLE agendamientoqr 
DROP COLUMN IF EXISTS cita_fech_crea,
DROP COLUMN IF EXISTS cita_fecha;

-- 2. Verificar la estructura final
DESCRIBE agendamientoqr;

-- Nota: La tabla debería quedar con las siguientes columnas:
-- id_age_qr (autoincrement, primary key)
-- pers_id (int)
-- codigo (varchar)
-- cita_id (int)
