-- Script para agregar campo habilitado a la tabla persona
-- Ejecutar este script en MySQL

-- Agregar campo habilitado con valor por defecto 1 (habilitado)
ALTER TABLE persona 
ADD COLUMN habilitado TINYINT(1) DEFAULT 1;

-- Verificar la estructura
DESCRIBE persona;

-- Nota: El campo habilitado almacenará el estado de acceso del paciente
-- 1 = Habilitado (puede agendar citas)
-- 0 = Deshabilitado (no puede agendar citas, debe acercarse presencialmente)
