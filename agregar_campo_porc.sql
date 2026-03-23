-- Script para agregar campo porc a la tabla medico
-- Ejecutar este script en MySQL

-- Agregar campo porc con valor por defecto 100
ALTER TABLE medico 
ADD COLUMN porc INT DEFAULT 100;

-- Verificar la estructura
DESCRIBE medico;

-- Nota: El campo porc almacenará el porcentaje de disponibilidad del médico
-- Valor por defecto: 100 (100% de disponibilidad)
